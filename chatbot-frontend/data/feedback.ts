export const FEEDBACK_RATING_META: Record<
  1 | 0 | -1,
  {
    label: string;
    scoreLabel: string;
    tone: "success" | "secondary" | "destructive";
    barColor: string;
  }
> = {
  1: {
    label: "Positive",
    scoreLabel: "Positive (+1)",
    tone: "success",
    barColor: "bg-emerald-500",
  },
  0: {
    label: "Neutral",
    scoreLabel: "Neutral (0)",
    tone: "secondary",
    barColor: "bg-muted-foreground",
  },
  [-1]: {
    label: "Negative",
    scoreLabel: "Negative (-1)",
    tone: "destructive",
    barColor: "bg-destructive",
  },
};
