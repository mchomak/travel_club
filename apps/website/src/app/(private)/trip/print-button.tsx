"use client";
import { Printer } from "lucide-react";
import s from "./trip.module.css";

export function PrintButton() {
  return <button className={s.print} onClick={() => window.print()}><Printer aria-hidden="true" />Распечатать программу</button>;
}
