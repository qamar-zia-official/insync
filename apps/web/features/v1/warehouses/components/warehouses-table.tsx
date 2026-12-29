import { WarehouseIcon } from "lucide-react";
import type { Warehouse } from "@repo/contracts";
import { Badge } from "@repo/ui/components/badge";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@repo/ui/components/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/table";

export function WarehousesTable({
  warehouses,
}: {
  warehouses: readonly Warehouse[];
}) {
  if (warehouses.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <WarehouseIcon />
          </EmptyMedia>
          <EmptyTitle>No warehouses yet</EmptyTitle>
          <EmptyDescription>
            Allocation falls back to the default warehouse until you add one.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Address</TableHead>
          <TableHead>State</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {warehouses.map((warehouse) => (
          <TableRow key={warehouse.id}>
            <TableCell className="font-medium">{warehouse.name}</TableCell>
            <TableCell className="text-muted-foreground">
              {[
                warehouse.address.line1,
                warehouse.address.city,
                warehouse.address.region,
                warehouse.address.postalCode,
                warehouse.address.countryCode,
              ]
                .filter(Boolean)
                .join(", ")}
            </TableCell>
            <TableCell>
              <Badge variant={warehouse.active ? "secondary" : "outline"}>
                {warehouse.active ? "active" : "inactive"}
              </Badge>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
