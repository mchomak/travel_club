"use client";

import { useState, type ComponentPropsWithoutRef } from "react";
import styles from "./variants.module.css";

type Options = Record<string, string>;

export function Variants({ label, options, value, onChange }: {
  label: string;
  options: Options;
  value: string;
  onChange: (key: string) => void;
}) {
  return <div className={styles.controls} role="group" aria-label={label}>
    {Object.entries(options).map(([key, title]) =>
      <button key={key} type="button" aria-pressed={value === key}
        onClick={() => onChange(key)}>{title}</button>
    )}
  </div>;
}

export function VariantSection({ label, options, children, ...props }:
  ComponentPropsWithoutRef<"section"> & { label: string; options: Options }) {
  const [value, setValue] = useState("original");
  return <section {...props} data-variant={value}>
    <Variants label={label} options={{ original: "Текущий", ...options }} value={value} onChange={setValue} />
    {children}
  </section>;
}
