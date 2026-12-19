import * as React from "react"

import { completeNumber } from "@/components/forms/numberInputSafety"
import { cn } from "@/lib/utils"

const Input = React.forwardRef(({ className, type, ...props }, ref) => {
  // Preserve the exact edit. Native number fields can turn 3,8 into 38 before any page event.
  const numberProps = type === "number" ? {
    type: "text",
    inputMode: props.inputMode ?? "decimal",
    role: "spinbutton",
    "data-number-entry": "",
    "aria-valuemin": props.min,
    "aria-valuemax": props.max,
    "aria-valuenow": completeNumber(props.value) ? Number(props.value) : undefined,
  } : null
  return (
    <input
      type={type}
      className={cn(
        "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className
      )}
      ref={ref}
      {...props} {...numberProps} />
  );
})
Input.displayName = "Input"

export { Input }
