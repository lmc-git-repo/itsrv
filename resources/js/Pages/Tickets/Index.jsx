import { useEffect, useState, useRef } from "react";
import AuthenticatedLayout from "@/Layouts/AuthenticatedLayout";
import { Head, usePage, router } from "@inertiajs/react";
import CreateTicketModal from "./Create";
import ShowTicketModal from "./Show";
import EditTicketModal from "./Edit";
import Pagination from "@/Components/Pagination";

export default function TicketsIndex({ tickets = [] }) {
    const { props, url } = usePage();
    const { flash, users = [], auth } = props;

    const urlParams = new URLSearchParams(
        url.split("?")[1] || ""
    );

    const [showCreate, setShowCreate] = useState(false);
    const [showView, setShowView] = useState(false);
    const [selectedTicket, setSelectedTicket] = useState(null);
    const [showEdit, setShowEdit] = useState(false);
    const [editTicket, setEditTicket] = useState(null);
    const [showDelete, setShowDelete] = useState(false);
    const [deleteTicket, setDeleteTicket] = useState(null);

    const [search, setSearch] = useState(
        urlParams.get("search") || ""
    );

    const [statusFilter, setStatusFilter] = useState(
        urlParams.get("status") || ""
    );

    const [departmentFilter, setDepartmentFilter] = useState(
        urlParams.get("department") || ""
    );

    const [resolvedByFilter, setResolvedByFilter] = useState(
        urlParams.get("resolved_by") || ""
    );

    const [activeRowId, setActiveRowId] = useState(null);

    const [isSearching, setIsSearching] = useState(false);
    const [isSearchFocused, setIsSearchFocused] = useState(false);

    const searchTimeoutRef = useRef(null);
    const filterRequestRef = useRef(null);
    const reloadRequestRef = useRef(null);
    const requestIdRef = useRef(0);

    const isSuperAdmin =
        auth?.user?.role === "superadmin";

    const ticketData =
        Array.isArray(tickets)
            ? tickets
            : tickets?.data ?? [];

    const ticketLinks =
        tickets?.links ?? [];

    const departments = [
        "Accounting", "Admin", "Assembly", "CMM", "COOP", "Deburring",
        "Die Casting", "Die Casting Engineering", "Die Mold", "Facilities",
        "Finance", "GA", "Guard House", "HR", "IMS", "IT",
        "Learning and Development", "Machine Engineering", "Machining", "MRO",
        "New Project", "PPC", "Purchasing", "QC", "Safety", "Sales",
    ];

    // Synchronize search and filters with the current URL.
    useEffect(() => {
        const params = new URLSearchParams(
            url.split("?")[1] || ""
        );

        clearTimeout(searchTimeoutRef.current);

        setSearch(params.get("search") || "");
        setStatusFilter(params.get("status") || "");
        setDepartmentFilter(params.get("department") || "");
        setResolvedByFilter(params.get("resolved_by") || "");
        setIsSearching(false);
    }, [url]);

    // Clean up pending search requests when leaving the page.
    useEffect(() => {
        return () => {
            clearTimeout(searchTimeoutRef.current);

            filterRequestRef.current?.cancel();
            reloadRequestRef.current?.cancel();
        };
    }, []);

    // Retain automatic ticket reload without interrupting searches.
    useEffect(() => {
        if (
            showCreate ||
            showEdit ||
            showDelete ||
            isSearching ||
            isSearchFocused ||
            search ||
            statusFilter ||
            departmentFilter ||
            resolvedByFilter
        ) {
            return;
        }

        const interval = setInterval(() => {
            if (reloadRequestRef.current) {
                return;
            }

            router.reload({
                only: ["tickets"],
                preserveScroll: true,
                preserveState: true,

                onCancelToken: (cancelToken) => {
                    reloadRequestRef.current = cancelToken;
                },

                onFinish: () => {
                    reloadRequestRef.current = null;
                },
            });
        }, 5000);

        return () => {
            clearInterval(interval);

            reloadRequestRef.current?.cancel();
            reloadRequestRef.current = null;
        };
    }, [
        showCreate,
        showEdit,
        showDelete,
        isSearching,
        isSearchFocused,
        search,
        statusFilter,
        departmentFilter,
        resolvedByFilter,
    ]);

    useEffect(() => {
        if (!selectedTicket) return;

        const updatedTicket =
            ticketData.find(
                (ticket) =>
                    ticket.id ===
                    selectedTicket.id
            );

        if (updatedTicket) {
            setSelectedTicket(
                updatedTicket
            );
        }
    }, [tickets]);

    const applyFilters = (params = {}, debounce = false) => {
        clearTimeout(searchTimeoutRef.current);

        const requestId = ++requestIdRef.current;

        filterRequestRef.current?.cancel();
        filterRequestRef.current = null;

        reloadRequestRef.current?.cancel();
        reloadRequestRef.current = null;

        setIsSearching(true);

        const filters = {
            search,
            status: statusFilter,
            department: departmentFilter,
            resolved_by: resolvedByFilter,
            ...params,
        };

        const queryParams = {
            page: 1,
        };

        Object.entries(filters).forEach(([key, value]) => {
            if (
                value !== null &&
                value !== undefined &&
                String(value).trim() !== ""
            ) {
                queryParams[key] = String(value).trim();
            }
        });

        const executeSearch = () => {
            if (requestId !== requestIdRef.current) {
                return;
            }

            router.get(
                route("tickets.index"),
                queryParams,
                {
                    preserveState: true,
                    preserveScroll: true,
                    replace: true,

                    onCancelToken: (cancelToken) => {
                        filterRequestRef.current = cancelToken;
                    },

                    onFinish: () => {
                        if (requestId === requestIdRef.current) {
                            filterRequestRef.current = null;
                            setIsSearching(false);
                        }
                    },
                }
            );
        };

        if (debounce) {
            searchTimeoutRef.current = setTimeout(
                executeSearch,
                400
            );
        } else {
            executeSearch();
        }
    };

    const getStatusBadgeClass = (status) => {
        switch (status) {
            case "Open":
                return "bg-slate-100 text-slate-700";
            case "Ongoing":
                return "bg-amber-100 text-amber-700";
            case "Resolved":
                return "bg-green-100 text-green-700";
            default:
                return "bg-slate-100 text-slate-700";
        }
    };

    const computeDaysOpen = (
        dateOpened,
        status,
        resolvedAt
    ) => {
        if (!dateOpened) return "-";

        const opened =
            new Date(dateOpened);

        const end =
            status === "Resolved" &&
            resolvedAt
                ? new Date(resolvedAt)
                : new Date();

        const diff =
            end - opened;

        return Math.max(
            Math.ceil(
                diff /
                    (1000 *
                        60 *
                        60 *
                        24)
            ),
            0
        );
    };

    // Use server-side filtered results directly.
    // Prevent duplicate filtering of paginated tickets.
    const filteredTickets = ticketData;

    const confirmDelete = () => {
        if (!deleteTicket) return;

        const currentPage =
            tickets?.current_page || 1;

        const isOnlyItemOnPage =
            ticketData.length === 1;

        const targetPage =
            currentPage > 1 &&
            isOnlyItemOnPage
                ? currentPage - 1
                : currentPage;

        router.delete(
            route(
                "tickets.destroy",
                deleteTicket.id
            ),
            {
                data: {
                    page: targetPage,
                    search,
                    status:
                        statusFilter ||
                        null,
                    department:
                        departmentFilter ||
                        null,
                    resolved_by:
                        resolvedByFilter ||
                        null,
                },
                preserveScroll: true,
                onFinish: () => {
                    setShowDelete(false);
                    setDeleteTicket(null);
                },
            }
        );
    };

    return (
        <AuthenticatedLayout
            header={
                <h2 className="text-lg font-semibold tracking-wide">
                    Tickets
                </h2>
            }
        >
            <Head title="Tickets" />

            {flash?.success && (
                <div className="mb-4 px-4 py-2 bg-green-100 text-green-700 rounded">
                    {flash.success}
                </div>
            )}

            <div className="flex items-center mb-6 gap-6">
                <div className="w-[20%]">
                    <input
                        type="text"
                        placeholder="Search"
                        value={search}
                        onFocus={() => {
                            setIsSearchFocused(true);
                        }}
                        onBlur={() => {
                            setIsSearchFocused(false);
                        }}
                        onChange={(e) => {
                            const value = e.target.value;

                            setSearch(value);

                            applyFilters(
                                {
                                    search: value,
                                },
                                true
                            );
                        }}
                        className="rounded-full px-4 py-2 text-sm text-[#101E33] w-full"
                    />
                </div>

                <div className="w-[20%]">
                    <select
                        value={statusFilter}
                        onChange={(e) => {
                            setStatusFilter(
                                e.target.value
                            );

                            applyFilters({
                                status:
                                    e.target.value,
                            });
                        }}
                        className="rounded-full px-4 py-2 text-sm text-[#101E33] w-full"
                    >
                        <option value="">
                            Select Status
                        </option>

                        <option value="Open">
                            Open
                        </option>

                        <option value="Ongoing">
                            Ongoing
                        </option>

                        <option value="Resolved">
                            Resolved
                        </option>
                    </select>
                </div>

                <div className="w-[26%]">
                    <select
                        value={
                            departmentFilter
                        }
                        onChange={(e) => {
                            setDepartmentFilter(
                                e.target.value
                            );

                            applyFilters({
                                department:
                                    e.target.value,
                            });
                        }}
                        className="rounded-full px-4 py-2 text-sm text-[#101E33] w-full"
                    >
                        <option value="">
                            Select Department
                        </option>

                        {departments.map(
                            (dep) => (
                                <option
                                    key={dep}
                                    value={dep}
                                >
                                    {dep}
                                </option>
                            )
                        )}
                    </select>
                </div>

                <div className="w-[22%] ml-auto">
                    <select
                        value={
                            resolvedByFilter
                        }
                        onChange={(e) => {
                            setResolvedByFilter(
                                e.target.value
                            );

                            applyFilters({
                                resolved_by:
                                    e.target.value,
                            });
                        }}
                        className="rounded-full px-4 py-2 text-sm text-[#101E33] w-full"
                    >
                        <option value="">
                            Resolved By
                        </option>

                        {users.map((u) => (
                            <option
                                key={u.id}
                                value={u.id}
                            >
                                {u.name}
                            </option>
                        ))}
                    </select>
                </div>

                <div className="ml-auto">
                    {isSuperAdmin && (
                        <button
                            onClick={() =>
                                setShowCreate(
                                    true
                                )
                            }
                            className="flex items-center gap-2 bg-green-500 hover:bg-green-600 text-white px-6 py-2 rounded-lg text-sm font-semibold"
                        >
                            🎫 Add
                        </button>
                    )}
                </div>
            </div>

            <div className="tickets-table-wrapper overflow-x-auto rounded-lg shadow-its bg-white">
                <table className="tickets-table w-full text-sm text-[#101E33] table-fixed">
                    <thead className="bg-gray-100 text-xs uppercase">
                        <tr>
                            <th className="px-4 py-3">
                                Ticket No.
                            </th>

                            <th className="px-4 py-3 text-center">
                                Employee Name
                            </th>

                            <th className="px-4 py-3 text-center">
                                Department
                            </th>

                            <th className="px-4 py-3 text-center">
                                Problem Description
                            </th>

                            <th className="px-4 py-3 text-center">
                                Status
                            </th>

                            <th className="px-4 py-3 text-center">
                                Days Open
                            </th>

                            <th className="px-4 py-3 text-center">
                                Resolved By
                            </th>

                            {isSuperAdmin && (
                                <th className="px-4 py-3 text-center">
                                    Actions
                                </th>
                            )}
                        </tr>
                    </thead>

                    <tbody>
                        {filteredTickets.length ===
                            0 && (
                            <tr>
                                <td
                                    colSpan={
                                        isSuperAdmin
                                            ? "8"
                                            : "7"
                                    }
                                    className="text-center py-8 text-gray-400"
                                >
                                    No tickets
                                    found.
                                </td>
                            </tr>
                        )}

                        {filteredTickets.map(
                            (t) => (
                                <tr
                                    key={t.id}
                                    className={`border-t cursor-pointer ${
                                        activeRowId ===
                                        t.id
                                            ? "bg-slate-100"
                                            : "hover:bg-slate-100"
                                    }`}
                                    onClick={() => {
                                        setSelectedTicket(
                                            t
                                        );

                                        setActiveRowId(
                                            t.id
                                        );

                                        setShowView(
                                            true
                                        );
                                    }}
                                >
                                    <td className="px-4 py-3 font-medium">
                                        {
                                            t.ticket_no
                                        }
                                    </td>

                                    <td className="px-4 py-3 text-center">
                                        {
                                            t.employee_name
                                        }
                                    </td>

                                    <td className="px-4 py-3 text-center">
                                        {
                                            t.department
                                        }
                                    </td>

                                    <td className="px-4 py-3 text-center">
                                        <div>
                                            {t.problem_description}
                                        </div>

                                        {t.status === "Ongoing" &&
                                            t.assignee?.name && (
                                                <div className="mt-2 text-sm font-semibold text-gray-700">
                                                    Assigned IT: {t.assignee.name}
                                                </div>
                                            )}
                                    </td>

                                    <td className="px-4 py-3">
                                        <div className="flex justify-center items-center">
                                            <span
                                                className={`inline-block px-3 py-1 text-xs rounded-full font-semibold ${getStatusBadgeClass(
                                                    t.status
                                                )}`}
                                            >
                                                {
                                                    t.status
                                                }
                                            </span>
                                        </div>
                                    </td>

                                    <td className="px-4 py-3 text-center">
                                        {computeDaysOpen(
                                            t.date_opened,
                                            t.status,
                                            t.resolved_at
                                        )}
                                    </td>

                                    <td className="px-4 py-3 text-center">
                                        {t.resolver
                                            ?.name ||
                                            "-"}
                                    </td>

                                    {isSuperAdmin && (
                                        <td
                                            className="px-4 py-3"
                                            onClick={(
                                                e
                                            ) =>
                                                e.stopPropagation()
                                            }
                                        >
                                            <div className="flex justify-center gap-4">
                                                <button
                                                    onClick={() => {
                                                        setEditTicket(
                                                            t
                                                        );

                                                        setShowEdit(
                                                            true
                                                        );
                                                    }}
                                                    className="text-blue-600 hover:text-blue-800"
                                                >
                                                    ✏️
                                                </button>

                                                <button
                                                    onClick={() => {
                                                        setDeleteTicket(
                                                            t
                                                        );

                                                        setShowDelete(
                                                            true
                                                        );
                                                    }}
                                                    className="text-red-600 hover:text-red-800"
                                                >
                                                    🗑️
                                                </button>
                                            </div>
                                        </td>
                                    )}
                                </tr>
                            )
                        )}
                    </tbody>
                </table>

                <Pagination
                    links={ticketLinks}
                    queryParams={{
                        search,
                        status:
                            statusFilter,
                        department:
                            departmentFilter,
                        resolved_by:
                            resolvedByFilter,
                    }}
                />
            </div>

            {isSuperAdmin && (
                <CreateTicketModal
                    show={showCreate}
                    onClose={() =>
                        setShowCreate(false)
                    }
                />
            )}

            <ShowTicketModal
                show={showView}
                ticket={selectedTicket}
                onClose={() => {
                    setShowView(false);
                    setActiveRowId(null);
                }}
            />

            {isSuperAdmin && (
                <EditTicketModal
                    show={showEdit}
                    ticket={editTicket}
                    onClose={() =>
                        setShowEdit(false)
                    }
                />
            )}

            {isSuperAdmin &&
                showDelete &&
                deleteTicket && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center">
                        <div
                            className="absolute inset-0 bg-black/60"
                            onClick={() =>
                                setShowDelete(
                                    false
                                )
                            }
                        />

                        <div className="relative bg-white rounded-xl w-full max-w-md p-6 shadow-xl z-10 text-center">
                            <button
                                onClick={() =>
                                    setShowDelete(
                                        false
                                    )
                                }
                                className="absolute top-4 right-4 text-gray-500 hover:text-black"
                            >
                                ✕
                            </button>

                            <h2 className="text-lg font-bold text-gray-900 mb-4">
                                DELETE TICKET
                            </h2>

                            <p className="text-sm text-gray-700 mb-6">
                                Are you sure
                                you want to
                                permanently
                                delete this
                                ticket?
                            </p>

                            <div className="flex justify-center gap-4">
                                <button
                                    onClick={() =>
                                        setShowDelete(
                                            false
                                        )
                                    }
                                    className="px-5 py-2 rounded bg-gray-500 text-white text-sm"
                                >
                                    Cancel
                                </button>

                                <button
                                    onClick={
                                        confirmDelete
                                    }
                                    className="px-5 py-2 rounded bg-red-600 hover:bg-red-700 text-white text-sm"
                                >
                                    Delete
                                </button>
                            </div>
                        </div>
                    </div>
                )}
        </AuthenticatedLayout>
    );
}