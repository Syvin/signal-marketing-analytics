import { useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
  type Table as TanstackTable,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronsUpDown, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

/**
 * One table implementation for the whole app: search, sort, pagination, dense
 * rows. At seven clients a card grid was enough; across the whole fleet the
 * scanning affordances are the product.
 *
 * The filter row lives ABOVE the table and scopes everything below it — never a
 * per-column control tucked inside the data.
 */
export function DataTable<TData>({
  columns,
  data,
  searchPlaceholder = "Search…",
  globalFilterFn,
  initialSorting = [],
  pageSize = 25,
  onRowClick,
  toolbar,
  emptyState,
  className,
}: {
  columns: ColumnDef<TData>[];
  data: TData[];
  searchPlaceholder?: string;
  globalFilterFn?: ((row: TData, query: string) => boolean) | undefined;
  initialSorting?: SortingState;
  pageSize?: number;
  onRowClick?: ((row: TData) => void) | undefined;
  toolbar?: React.ReactNode;
  emptyState?: React.ReactNode;
  className?: string | undefined;
}) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [query, setQuery] = useState("");

  const filtered =
    query.trim() === "" || globalFilterFn === undefined
      ? data
      : data.filter((row) => globalFilterFn(row, query.trim().toLowerCase()));

  // React Compiler declines to memoize components using this hook because it returns
  // functions. That is fine here: the table is the leaf of this subtree, so re-rendering
  // it costs nothing we would otherwise save.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table: TanstackTable<TData> = useReactTable({
    data: filtered,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
  });

  const rows = table.getRowModel().rows;

  return (
    <div className={cn("space-y-3", className)}>
      <div className="flex flex-wrap items-center gap-2">
        {globalFilterFn ? (
          <div className="relative min-w-56 flex-1">
            <Search
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
              aria-hidden
            />
            <Input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="h-9 pl-8"
            />
          </div>
        ) : null}
        {toolbar}
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="hover:bg-transparent">
                {headerGroup.headers.map((header) => {
                  const sortable = header.column.getCanSort();
                  const direction = header.column.getIsSorted();
                  return (
                    <TableHead key={header.id} className="whitespace-nowrap">
                      {header.isPlaceholder ? null : sortable ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="hover:text-foreground -ml-1 inline-flex items-center gap-1 rounded px-1 py-0.5 focus-visible:ring-2 focus-visible:outline-none"
                          aria-label={`Sort by ${header.column.id}`}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {direction === "asc" ? (
                            <ArrowUp className="size-3" aria-hidden />
                          ) : direction === "desc" ? (
                            <ArrowDown className="size-3" aria-hidden />
                          ) : (
                            <ChevronsUpDown className="size-3 opacity-40" aria-hidden />
                          )}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-32 p-0">
                  {emptyState ?? (
                    <div className="text-muted-foreground flex h-32 items-center justify-center text-sm">
                      Nothing matches that filter.
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow
                  key={row.id}
                  {...(onRowClick
                    ? {
                        onClick: () => {
                          onRowClick(row.original);
                        },
                        onKeyDown: (event: React.KeyboardEvent) => {
                          if (event.key === "Enter") onRowClick(row.original);
                        },
                        tabIndex: 0,
                        className: "cursor-pointer focus-visible:bg-muted/60 outline-none",
                      }
                    : {})}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {table.getPageCount() > 1 ? (
        <div className="flex items-center justify-between gap-2">
          <p className="text-muted-foreground text-xs">
            Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()} ·{" "}
            {filtered.length} rows
          </p>
          <div className="flex gap-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                table.previousPage();
              }}
              disabled={!table.getCanPreviousPage()}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                table.nextPage();
              }}
              disabled={!table.getCanNextPage()}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
