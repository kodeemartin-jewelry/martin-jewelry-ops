"use client";
import { useState } from "react";

const TYPES = [
  { value: "repair", label: "Repair", title: "Repair", quote: true },
  { value: "appraisal", label: "Appraisal", title: "Appraisal", quote: true },
  { value: "cleaning", label: "Cleaning", title: "Clean and inspect", quote: false },
  { value: "custom_design", label: "Custom design", title: "Custom design", quote: true },
];

export function JobTypeFields() {
  const [type, setType] = useState("repair");
  const [needsQuote, setNeedsQuote] = useState(true);
  const [title, setTitle] = useState("");
  return (
    <>
      <fieldset className="sm:col-span-2">
        <legend className="label">Job type</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {TYPES.map((t) => (
            <label key={t.value} className={`cursor-pointer rounded-lg border px-3 py-2.5 text-center text-sm font-semibold ${type === t.value ? "border-navy bg-baby" : "border-ink-line bg-white"}`}>
              <input type="radio" name="job_type" value={t.value} checked={type === t.value} className="sr-only"
                onChange={() => { setType(t.value); setNeedsQuote(t.quote); if (!title) setTitle(""); }} />
              {t.label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block sm:col-span-2">
        <span className="label">Title</span>
        <input name="title" required className="input" value={title} onChange={(e) => setTitle(e.target.value)}
          placeholder={TYPES.find((t) => t.value === type)?.title === "Repair" ? "Prong repair" : TYPES.find((t) => t.value === type)?.title} />
      </label>
      <label className="flex items-start gap-3 rounded-lg bg-cream p-3 sm:col-span-2">
        <input type="checkbox" name="requires_quote" checked={needsQuote} onChange={(e) => setNeedsQuote(e.target.checked)} className="mt-1 h-4 w-4" />
        <span className="text-sm">
          <span className="font-semibold">Needs a quote from the jeweler</span>
          <span className="block text-ink-muted">Turn off for jobs with no price to approve, like most cleanings. They skip straight to In progress.</span>
        </span>
      </label>
    </>
  );
}
