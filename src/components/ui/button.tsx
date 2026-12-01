import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "button-base",
  {
    variants: {
      variant: {
        default: "button-default",
        destructive:
          "button-destructive",
        outline:
          "button-outline",
        secondary:
          "button-secondary",
        ghost:
          "button-ghost",
        link: "button-link",
      },
      size: {
        default: "button-size-default",
        sm: "button-sm",
        lg: "button-lg",
        icon: "ui-size-9",
        "icon-sm": "ui-size-8",
        "icon-lg": "ui-size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }

