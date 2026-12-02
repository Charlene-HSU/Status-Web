import type { ComponentProps, ReactNode, ReactElement } from "react";
import { Button as BaseButton } from "@base-ui/react/button";
import { Tooltip } from "@base-ui/react/tooltip";
import { Menu } from "@base-ui/react/menu";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Input as BaseInput } from "@base-ui/react/input";
import { Field } from "@base-ui/react/field";
import { Form } from "@base-ui/react/form";
import { Select } from "@base-ui/react/select";
import { Checkbox } from "@base-ui/react/checkbox";
import { Tabs } from "@base-ui/react/tabs";
import { Toast } from "@base-ui/react/toast";
import { Meter } from "@base-ui/react/meter";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "./cn";

export const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue";
export function buttonVariants(className?: string) {
  return cn(
    "inline-flex h-control items-center justify-center gap-2 rounded-md border border-rule bg-surface px-4 font-mono text-body hover:border-gray data-disabled:opacity-50",
    focusRing,
    className,
  );
}
export function Button({
  className,
  ...props
}: Omit<ComponentProps<typeof BaseButton>, "className"> & { className?: string }) {
  return <BaseButton className={buttonVariants(className)} {...props} />;
}
export function Input({
  className,
  ...props
}: Omit<ComponentProps<typeof BaseInput>, "className"> & { className?: string }) {
  return (
    <BaseInput
      className={cn(
        "h-control w-full rounded-md border border-rule bg-background px-3 text-body",
        focusRing,
        className,
      )}
      {...props}
    />
  );
}
export function TextArea(props: ComponentProps<"textarea">) {
  return (
    <Field.Control
      render={<textarea {...props} />}
      className={cn(
        "min-h-40 w-full rounded-md border border-rule bg-background p-3 font-mono text-body",
        focusRing,
        props.className,
      )}
    />
  );
}
export { Field, Form, Tabs, Toast };
export function Hint({ children, content }: { children: ReactElement; content: ReactNode }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={8} className="z-50">
          <Tooltip.Popup className="max-w-80 rounded-md border border-rule bg-surface p-3 text-body">
            {content}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
export const TooltipProvider = Tooltip.Provider;
export function Dropdown({
  label,
  items,
}: {
  label: ReactNode;
  items: { label: ReactNode; onClick?: () => void; render?: ReactElement }[];
}) {
  return (
    <Menu.Root>
      <Menu.Trigger className={buttonVariants()}>
        {label}
        <ChevronDown className="size-4" aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={8} className="z-50">
          <Menu.Popup className="min-w-40 rounded-md border border-rule bg-surface p-2">
            {items.map((item, index) => (
              <Menu.Item
                key={index}
                render={item.render}
                onClick={item.onClick}
                className={cn(
                  "flex cursor-default rounded-sm px-3 py-2 text-body data-highlighted:bg-rule",
                  focusRing,
                )}
              >
                {item.label}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
export function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <Select.Root items={options} value={value} onValueChange={(v) => v !== null && onChange(v)}>
      <div className="flex flex-col gap-2">
        <Select.Label className="text-body text-gray">{label}</Select.Label>
        <Select.Trigger className={buttonVariants("justify-between")}>
          <Select.Value />
          <Select.Icon>
            <ChevronDown className="size-4" />
          </Select.Icon>
        </Select.Trigger>
      </div>
      <Select.Portal>
        <Select.Positioner className="z-50" sideOffset={4}>
          <Select.Popup className="min-w-40 rounded-md border border-rule bg-surface p-2">
            <Select.List>
              {options.map((item) => (
                <Select.Item
                  key={item.value}
                  value={item.value}
                  className={cn(
                    "flex items-center gap-2 rounded-sm px-3 py-2 text-body data-highlighted:bg-rule",
                    focusRing,
                  )}
                >
                  <Select.ItemText>{item.label}</Select.ItemText>
                  <Select.ItemIndicator>
                    <Check className="size-4" />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
export function CheckField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-3 text-body">
      <Checkbox.Root
        checked={checked}
        onCheckedChange={onChange}
        className={cn(
          "flex size-5 items-center justify-center rounded-xs border border-gray data-checked:border-green data-checked:text-green",
          focusRing,
        )}
      >
        <Checkbox.Indicator>
          <Check className="size-4" />
        </Checkbox.Indicator>
      </Checkbox.Root>
      {label}
    </label>
  );
}
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirm,
  cancel,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description: string;
  confirm: string;
  cancel: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-40 bg-black/75" />
        <AlertDialog.Popup className="fixed inset-x-4 top-1/2 z-50 mx-auto flex max-w-120 -translate-y-1/2 flex-col gap-6 rounded-lg border border-rule bg-surface p-6">
          <AlertDialog.Title className="text-h2">{title}</AlertDialog.Title>
          <AlertDialog.Description className="text-gray">{description}</AlertDialog.Description>
          <div className="flex justify-end gap-3">
            <AlertDialog.Close className={buttonVariants()}>{cancel}</AlertDialog.Close>
            <Button
              className="border-green text-green"
              onClick={() => {
                onConfirm();
                onOpenChange(false);
              }}
            >
              {confirm}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
export function ToastList({ dismiss }: { dismiss: string }) {
  const { toasts } = Toast.useToastManager();
  return (
    <Toast.Portal>
      <Toast.Viewport className="fixed right-4 bottom-4 z-50 flex max-w-80 flex-col gap-2">
        {toasts.map((toast) => (
          <Toast.Root
            key={toast.id}
            toast={toast}
            className="rounded-md border border-rule bg-surface p-4"
          >
            <Toast.Content className="flex items-center gap-4">
              <Toast.Title />
              <Toast.Close className={buttonVariants()}>{dismiss}</Toast.Close>
            </Toast.Content>
          </Toast.Root>
        ))}
      </Toast.Viewport>
    </Toast.Portal>
  );
}
export function UsageMeter({
  label,
  value,
  warning = 75,
  critical = 90,
  unavailable,
}: {
  label: string;
  value: number | null;
  warning?: number;
  critical?: number;
  unavailable: string;
}) {
  if (value === null)
    return (
      <p className="text-body text-gray">
        {label}: {unavailable}
      </p>
    );
  return (
    <Meter.Root value={Math.min(100, Math.max(0, value))} className="grid grid-cols-2 gap-2">
      <Meter.Label className="text-body">{label}</Meter.Label>
      <Meter.Value className="text-right font-mono text-body" />
      <Meter.Track className="col-span-2 h-2 overflow-hidden rounded-xs bg-rule">
        <Meter.Indicator
          className={value >= critical ? "bg-red" : value >= warning ? "bg-yellow" : "bg-green"}
        />
      </Meter.Track>
    </Meter.Root>
  );
}
