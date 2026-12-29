"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/components/select";
import { selectOrganizationAction } from "../app/(console)/actions/select-organization";

export function OrgPicker({
  organizations,
  currentOrgId,
}: {
  organizations: readonly { id: string; name: string }[];
  currentOrgId: string | null;
}) {
  if (organizations.length === 0) {
    return (
      <span className="text-xs text-muted-foreground">No organizations yet</span>
    );
  }

  return (
    <Select
      onValueChange={(value) => {
        const formData = new FormData();
        formData.set("organizationId", value);
        void selectOrganizationAction(formData);
      }}
      value={currentOrgId ?? ""}
    >
      <SelectTrigger aria-label="Organization" className="w-44" size="sm">
        <SelectValue placeholder="Organization" />
      </SelectTrigger>
      <SelectContent>
        {organizations.map((org) => (
          <SelectItem key={org.id} value={org.id}>
            {org.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
