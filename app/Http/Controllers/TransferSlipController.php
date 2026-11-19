<?php

namespace App\Http\Controllers;

use App\Models\TransferSlip;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Inertia\Inertia;
use PhpOffice\PhpWord\TemplateProcessor;
use PhpOffice\PhpWord\Settings;
use Illuminate\Support\Facades\DB;

class TransferSlipController extends Controller
{
    public function index()
    {
        DB::table('transfer_slips')
            ->whereIn('equipment', [
                'Desktop-peripherals',
                'Desktop pheriperals',
                'Desktop-pheriperals',
                'Desktop peripheral',
            ])
            ->update(['equipment' => 'Desktop']);

        $records = TransferSlip::latest()
            ->leftJoin('users', 'transfer_slips.created_by', '=', 'users.id')
            ->select(
                'transfer_slips.*',
                'users.name as created_by_name'
            )
            ->paginate(10); // ✅ PAGINATION ONLY

        return Inertia::render('TransferSlip/Index', [
            'records' => $records,
            'user' => Auth::user()->name,
        ]);
    }

    public function store(Request $request)
    {
        /* =====================================================
           ✅ FIX ONLY: USE AUTO-INCREMENT ID FOR TS NUMBER
           ===================================================== */

        $latestId = TransferSlip::max('id') ?? 0;
        $nextNumber = $latestId + 1;

        $transferSlipNo = 'TS-' . str_pad($nextNumber, 4, '0', STR_PAD_LEFT);

        TransferSlip::create([
            'transfer_slip_no' => $transferSlipNo,
            'to' => $request->to,
            'from' => $request->from,
            'date' => $request->date,
            'equipment' => $request->equipment,
            'quantity' => $request->quantity,
            'description' => $request->description,
            'origin' => $request->origin,
            'destination' => $request->destination,
            'remarks' => $request->remarks,
            'created_by' => Auth::id(),
        ]);

        return redirect()->back();
    }

    public function update(Request $request, TransferSlip $transferslip)
    {
        $transferslip->update($request->all());
        return redirect()->back();
    }

    public function destroy(TransferSlip $transferslip)
    {
        $transferslip->delete();
        return redirect()->back();
    }

    public function downloadWord(TransferSlip $transferslip)
    {
        // FIX: Prevent invalid XML characters in Word documents.
        Settings::setOutputEscapingEnabled(true);

        $templatePath = resource_path('templates/Transfer Slip Sample.docx');

        if (!file_exists($templatePath)) {
            abort(404, 'Transfer Slip template file not found.');
        }

        $template = new TemplateProcessor($templatePath);

        $template->setValue('transfer_slip_no', $transferslip->transfer_slip_no);
        $template->setValue('to', $transferslip->to);
        $template->setValue('from', $transferslip->from);
        $template->setValue('date', $transferslip->date);
        $template->setValue('equipment', $transferslip->equipment);

        $qty         = preg_split("/\r\n|\n|\r/", $transferslip->quantity ?? '');
        $desc        = preg_split("/\r\n|\n|\r/", $transferslip->description ?? '');
        $origin      = preg_split("/\r\n|\n|\r/", $transferslip->origin ?? '');
        $destination = preg_split("/\r\n|\n|\r/", $transferslip->destination ?? '');
        $remarks     = preg_split("/\r\n|\n|\r/", $transferslip->remarks ?? '');

        $rowCount = max(
            count($qty),
            count($desc),
            count($origin),
            count($destination),
            count($remarks)
        );

        $template->cloneRow('qty', $rowCount);

        for ($i = 0; $i < $rowCount; $i++) {
            $template->setValue('qty#' . ($i + 1), trim($qty[$i] ?? ''));
            $template->setValue('desc#' . ($i + 1), trim($desc[$i] ?? ''));
            $template->setValue('origin#' . ($i + 1), trim($origin[$i] ?? ''));
            $template->setValue('destination#' . ($i + 1), trim($destination[$i] ?? ''));
            $template->setValue('remarks#' . ($i + 1), trim($remarks[$i] ?? ''));
        }

        $fileName = 'Transfer_Slip_' . $transferslip->transfer_slip_no . '.docx';

        // FIX: Generate the document in a temporary file first.
        $tempFolder = storage_path('app/temp');

        if (!is_dir($tempFolder)) {
            mkdir($tempFolder, 0755, true);
        }

        $tempPath = tempnam($tempFolder, 'TS_');

        if ($tempPath === false) {
            abort(500, 'Unable to create temporary Word document.');
        }

        try {
            $template->saveAs($tempPath);

            // FIX: Correct duplicate internal Word paragraph IDs.
            $this->repairWordDocument($tempPath);

            clearstatcache(true, $tempPath);

            // FIX: Remove unwanted buffered output before download.
            while (ob_get_level() > 0) {
                $buffer = ob_get_status();

                if (!($buffer['flags'] & PHP_OUTPUT_HANDLER_REMOVABLE)) {
                    if ($buffer['flags'] & PHP_OUTPUT_HANDLER_CLEANABLE) {
                        ob_clean();
                    }

                    break;
                }

                ob_end_clean();
            }

            return response()->download($tempPath, $fileName, [
                'Content-Type' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'Cache-Control' => 'no-store, no-cache, must-revalidate',
                'Pragma' => 'no-cache',
                'X-Content-Type-Options' => 'nosniff',
            ])->deleteFileAfterSend(true);

        } catch (\Throwable $e) {
            if (file_exists($tempPath)) {
                unlink($tempPath);
            }

            throw $e;
        }
    }

    // FIX: Repair duplicate paragraph IDs without changing the Word layout.
    private function repairWordDocument(string $filePath): void
    {
        $zip = new \ZipArchive();

        if ($zip->open($filePath) !== true) {
            throw new \RuntimeException(
                'Unable to open the generated Word document.'
            );
        }

        $previousLibxmlSetting = libxml_use_internal_errors(true);

        try {
            $xmlPath = 'word/document.xml';
            $xml = $zip->getFromName($xmlPath);

            if ($xml === false) {
                throw new \RuntimeException(
                    'The generated Word document is missing document.xml.'
                );
            }

            $dom = new \DOMDocument();
            $dom->preserveWhiteSpace = true;
            $dom->formatOutput = false;

            if (!$dom->loadXML($xml, LIBXML_NONET)) {
                throw new \RuntimeException(
                    'The generated Word document contains invalid XML.'
                );
            }

            $namespace = 'http://schemas.microsoft.com/office/word/2010/wordml';

            $xpath = new \DOMXPath($dom);
            $xpath->registerNamespace('w14', $namespace);

            $nodes = $xpath->query('//*[@w14:paraId]');

            $reservedIds = [];
            $usedIds = [];
            $modified = false;

            // Collect all existing paragraph IDs.
            foreach ($nodes as $node) {
                $paragraphId = strtoupper(
                    $node->getAttributeNS($namespace, 'paraId')
                );

                $reservedIds[$paragraphId] = true;
            }

            // Replace only duplicate or invalid paragraph IDs.
            foreach ($nodes as $node) {
                $paragraphId = strtoupper(
                    $node->getAttributeNS($namespace, 'paraId')
                );

                $isValid = preg_match('/^[0-9A-F]{8}$/', $paragraphId)
                    && hexdec($paragraphId) > 0
                    && hexdec($paragraphId) < 0x80000000;

                if (!$isValid || isset($usedIds[$paragraphId])) {
                    do {
                        $newId = sprintf(
                            '%08X',
                            random_int(1, 2147483647)
                        );
                    } while (isset($reservedIds[$newId]));

                    $node->setAttributeNS(
                        $namespace,
                        'w14:paraId',
                        $newId
                    );

                    $reservedIds[$newId] = true;
                    $paragraphId = $newId;
                    $modified = true;
                }

                $usedIds[$paragraphId] = true;
            }

            // Update only the affected XML file inside the DOCX.
            if ($modified) {
                $updatedXml = $dom->saveXML();

                if ($updatedXml === false) {
                    throw new \RuntimeException(
                        'Unable to save the corrected Word XML.'
                    );
                }

                if (!$zip->addFromString($xmlPath, $updatedXml)) {
                    throw new \RuntimeException(
                        'Unable to update the Word document XML.'
                    );
                }
            }

        } finally {
            libxml_clear_errors();
            libxml_use_internal_errors($previousLibxmlSetting);

            if (!$zip->close()) {
                throw new \RuntimeException(
                    'Unable to finalize the Word document.'
                );
            }
        }
    }
}