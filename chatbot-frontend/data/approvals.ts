export const APPROVAL_STATUS_META: Record<
  ApprovalItem["status"],
  { label: string; tone: "default" | "secondary" | "destructive" }
> = {
  pending: { label: "Pending", tone: "secondary" },
  approved: { label: "Approved", tone: "default" },
  rejected: { label: "Rejected", tone: "destructive" },
};

export const APPROVAL_TRIGGER_META: Record<
  string,
  { label: string; description: string }
> = {
  delete_action: {
    label: "Delete Action",
    description: "Prompt requested deleting or purging documents, records, or history.",
  },
  export_action: {
    label: "Data Export",
    description: "Prompt requested exporting, dumping, or bulk-extracting data.",
  },
  external_send: {
    label: "External Send",
    description: "Prompt requested emailing or sending information to recipients.",
  },
  policy_change: {
    label: "Policy Change",
    description: "Prompt requested updating or modifying governance or business policies.",
  },
  sensitive_action: {
    label: "Sensitive Action",
    description: "Prompt triggered human-in-the-loop administrator review.",
  },
};
