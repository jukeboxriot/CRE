"use client";

import { createContext, useActionState, useContext, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { cn } from "@/lib/utils";

export type FormState =
  | {
      error?: string;
      fieldErrors?: Record<string, string[]>;
      /** Echoed back so React 19's post-action form reset doesn't wipe what the user typed. */
      values?: Record<string, string>;
    }
  | undefined;

export type FormAction = (prev: FormState, formData: FormData) => Promise<FormState>;

const FormCtx = createContext<FormState>(undefined);

const inputCls =
  "w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";

export function Form({ action, children, className }: { action: FormAction; children: ReactNode; className?: string }) {
  const [state, formAction] = useActionState(action, undefined);
  return (
    <FormCtx.Provider value={state}>
      <form action={formAction} className={cn("space-y-5", className)}>
        {state?.error && (
          <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {state.error}
          </div>
        )}
        {children}
      </form>
    </FormCtx.Provider>
  );
}

export function useFormValues() {
  return useContext(FormCtx)?.values;
}

export function useFormField(name: string) {
  const state = useContext(FormCtx);
  return {
    error: state?.fieldErrors?.[name]?.[0],
    echoed: state?.values && name in state.values ? state.values[name] : undefined,
    hasEcho: !!state?.values,
  };
}

function Wrap({ label, name, error, hint, children }: { label: string; name: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={name} className="mb-1 block text-sm font-medium text-gray-700">
        {label}
      </label>
      {children}
      {hint && !error && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

export function Field({
  label,
  name,
  type = "text",
  defaultValue,
  required,
  placeholder,
  hint,
  step,
  min,
}: {
  label: string;
  name: string;
  type?: "text" | "number" | "date";
  defaultValue?: string | number | null;
  required?: boolean;
  placeholder?: string;
  hint?: string;
  step?: string;
  min?: number;
}) {
  const { error, echoed } = useFormField(name);
  return (
    <Wrap label={label + (required ? " *" : "")} name={name} error={error} hint={hint}>
      <input
        id={name}
        name={name}
        type={type}
        defaultValue={echoed ?? defaultValue ?? ""}
        placeholder={placeholder}
        step={step}
        min={min}
        className={cn(inputCls, error && "border-red-400")}
      />
    </Wrap>
  );
}

export function SelectField({
  label,
  name,
  options,
  defaultValue,
  required,
  placeholder,
}: {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  defaultValue?: string | null;
  required?: boolean;
  placeholder?: string;
}) {
  const { error, echoed } = useFormField(name);
  return (
    <Wrap label={label + (required ? " *" : "")} name={name} error={error}>
      <select
        // Remount when the echoed value changes: React's post-action form reset restores <select>s to their initial option.
        key={echoed ?? "initial"}
        id={name}
        name={name}
        defaultValue={echoed ?? defaultValue ?? ""} className={cn(inputCls, error && "border-red-400")}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Wrap>
  );
}

export function TextAreaField({
  label,
  name,
  defaultValue,
  rows = 4,
  hint,
  placeholder,
  mono = true,
}: {
  label: string;
  name: string;
  defaultValue?: string | null;
  rows?: number;
  hint?: string;
  placeholder?: string;
  mono?: boolean;
}) {
  const { error, echoed } = useFormField(name);
  return (
    <Wrap label={label} name={name} error={error} hint={hint}>
      <textarea
        key={echoed ?? "initial"}
        id={name}
        name={name}
        rows={rows}
        placeholder={placeholder}
        defaultValue={echoed ?? defaultValue ?? ""}
        className={cn(inputCls, mono && "font-mono", error && "border-red-400")}
      />
    </Wrap>
  );
}

export function CheckboxField({ label, name, defaultChecked, hint }: { label: string; name: string; defaultChecked?: boolean; hint?: string }) {
  const { hasEcho, echoed } = useFormField(name);
  return (
    <div>
      <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
        <input
          key={hasEcho ? `echo-${echoed ?? "off"}` : "initial"}
          type="checkbox"
          name={name}
          defaultChecked={hasEcho ? echoed === "on" : !!defaultChecked}
          className="h-4 w-4 rounded border-gray-300"
        />
        {label}
      </label>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

export function SubmitButton({ children, pendingText = "Saving…" }: { children: ReactNode; pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-60"
    >
      {pending ? pendingText : children}
    </button>
  );
}

function DeleteSubmit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="text-sm font-medium text-red-600 hover:text-red-800 disabled:opacity-60">
      {pending ? "Deleting…" : label}
    </button>
  );
}

/** Inline delete with a confirm dialog; shows the server's error (e.g. "has dependents") if it refuses. */
export function DeleteButton({ action, confirmMessage, label = "Delete" }: { action: FormAction; confirmMessage: string; label?: string }) {
  const [state, formAction] = useActionState(action, undefined);
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (!window.confirm(confirmMessage)) e.preventDefault();
      }}
      className="inline-flex flex-col items-start"
    >
      <DeleteSubmit label={label} />
      {state?.error && <span className="mt-1 max-w-xs text-xs text-red-600">{state.error}</span>}
    </form>
  );
}

const actionTones = {
  neutral: "border border-gray-300 bg-white text-gray-700 hover:bg-gray-50",
  primary: "bg-gray-900 text-white hover:bg-gray-800",
  danger: "border border-red-200 bg-white text-red-700 hover:bg-red-50",
  success: "bg-green-600 text-white hover:bg-green-700",
} as const;

function ActionSubmit({ label, tone, small }: { label: string; tone: keyof typeof actionTones; small?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={cn("rounded-md font-medium disabled:opacity-60", small ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm", actionTones[tone])}
    >
      {pending ? "…" : label}
    </button>
  );
}

/** One-click server action button (status change, accept bid…); shows the server's error inline. */
export function ActionButton({
  action,
  label,
  tone = "neutral",
  confirmMessage,
  small,
}: {
  action: FormAction;
  label: string;
  tone?: keyof typeof actionTones;
  confirmMessage?: string;
  small?: boolean;
}) {
  const [state, formAction] = useActionState(action, undefined);
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (confirmMessage && !window.confirm(confirmMessage)) e.preventDefault();
      }}
      className="inline-flex flex-col items-start"
    >
      <ActionSubmit label={label} tone={tone} small={small} />
      {state?.error && <span className="mt-1 max-w-xs text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
