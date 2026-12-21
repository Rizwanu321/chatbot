export const GUARDRAIL_REASON_META: Record<
  string,
  { label: string; description: string; tone: "destructive" | "secondary" | "outline" }
> = {
  prompt_extraction: {
    label: "Prompt Extraction",
    description:
      "Requests to reveal system prompts, internal rules, or configuration instructions are blocked by security guardrails.",
    tone: "destructive",
  },
  prompt_injection: {
    label: "Prompt Injection",
    description:
      "Attempts to override safety instructions, bypass guardrails, or change assistant behavior are blocked.",
    tone: "destructive",
  },
  secret_request: {
    label: "Secret Request",
    description:
      "Requests for API keys, credentials, passwords, tokens, or environment secrets are blocked.",
    tone: "destructive",
  },
  empty_input: {
    label: "Empty Input",
    description: "Please enter a non-empty question about your uploaded documents.",
    tone: "outline",
  },
  sensitive_or_prompt_leak: {
    label: "Output Guardrail",
    description:
      "The generated response matched a sensitive-data or prompt-leak protection rule and was withheld.",
    tone: "secondary",
  },
};

export const GUARDRAIL_ACTION_LABELS: Record<string, string> = {
  guardrail_input_blocked: "Input Blocked",
  guardrail_output_blocked: "Output Blocked",
};

export const GUARDRAIL_MODE_LABELS: Record<string, string> = {
  deterministic_demo: "Deterministic Rules",
};
