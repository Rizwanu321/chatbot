import * as React from "react";

import { cn } from "@lib/utils";

export type InputProps = React.ComponentProps<"input"> & {
  startContent?: React.ReactNode;
  endContent?: React.ReactNode;
  wrapperClassName?: string;
};

const baseInputClasses =
  "flex h-9 w-full rounded-lg border border-input bg-background/80 px-3 py-1 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, startContent, endContent, wrapperClassName, ...props }, ref) => {
    if (!startContent && !endContent) {
      return (
        <input
          type={type}
          className={cn(baseInputClasses, className)}
          ref={ref}
          {...props}
        />
      );
    }

    return (
      <div className={cn("relative flex items-center", wrapperClassName)}>
        {startContent && (
          <span className="pointer-events-none absolute left-3 flex items-center text-muted-foreground">
            {startContent}
          </span>
        )}
        <input
          type={type}
          className={cn(
            baseInputClasses,
            startContent && "pl-9",
            endContent && "pr-9",
            className,
          )}
          ref={ref}
          {...props}
        />
        {endContent && (
          <span className="absolute right-2.5 flex items-center">{endContent}</span>
        )}
      </div>
    );
  },
);
Input.displayName = "Input";

export { Input };
