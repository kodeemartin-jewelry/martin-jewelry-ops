import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaffPage } from "@/lib/auth";
import { withStaff } from "@/lib/db";
import { getWorkOrderDetail, listStaff } from "@/lib/services/work-orders";
import {
  addDays, APPT_LABEL, customerName, customerShortName, formatDate, formatDateTime, formatPrice, JOB_TYPE_LABEL,
  relativeDay, STATUS_LABEL, todayInStore,
} from "@/lib/format";
import { clientbookQuoteText } from "@/lib/quote-text";
import { STATUS_FLOW } from "@/lib/types";
import { Card, Field, Pill, QuotePill, StatusPill } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { CopyQuoteButton, StepButton } from "@/components/client-buttons";
import { PhotoUploader } from "@/components/photo-uploader";
import {
  addEmailLinkAction, createQuoteAction, markQuoteSentAction, recordDecisionAction, setFollowUpAction, updateWorkOrderAction,
} from "@/app/actions";

export const metadata = { title: "Work order" };

export default async function WorkOrderPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }>;
}) {
  const staff = await requireStaffPage();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [detail, staffList] = await withStaff(staff.id, (tx) => Promise.all([getWorkOrderDetail(tx, id), listStaff(tx)]));
  if (!detail) notFound();
  const { workOrder: wo, customer, quotes, attachments, activity, appointments, emailLinks } = detail;

  const isJeweler = staff.role === "jeweler" || staff.role === "admin";
  const isCR = staff.role === "customer_relations" || staff.role === "admin";
  const latest = quotes[0];
  const photos = attachments.filter((a) => a.upload_status === "uploaded" && a.mime_type.startsWith("image/"));
  const docs = attachments.filter((a) => a.upload_status === "uploaded" && !a.mime_type.startsWith("image/"));
  const failed = attachments.filter((a) => a.upload_status !== "uploaded" && a.uploaded_by === staff.id)
    .map((a) => ({ id: a.id, file_name: a.file_name, last_error: a.last_error }));
  const today = todayInStore();
  const flow = wo.requires_quote ? STATUS_FLOW : STATUS_FLOW.filter((s) => !["needs_quote", "ready_to_send", "awaiting_approval"].includes(s));
  const currentIdx = flow.indexOf(wo.status);
  const canQuote = isJeweler && ["intake", "needs_quote", "ready_to_send", "awaiting_approval", "in_progress"].includes(wo.status);

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-3 text-sm">
        <Link href="/work-orders" className="font-semibold text-navy hover:underline">‹ Work orders</Link>
      </div>
      {sp.created && (
        <div className="mb-4 rounded-lg bg-baby px-4 py-2.5 text-sm font-semibold">
          Work order #{wo.number} created. Add intake photos below{wo.requires_quote ? ", then the jeweler enters the quote." : "."}
        </div>
      )}

      <div className="mb-5">
        <div className="eyebrow">Work order #{wo.number} · {JOB_TYPE_LABEL[wo.job_type]}</div>
        <h1 className="h-display mt-1 text-4xl">{wo.title}</h1>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold">
            {customerShortName(customer)} · <Link href={`/customers/${customer.id}`} className="underline-offset-2 hover:underline">View profile</Link>
            {customer.phone && <span className="ml-2 font-normal text-ink-muted">{customer.phone}</span>}
          </div>
          <StatusPill status={wo.status} />
        </div>
      </div>

      {/* status flow */}
      <ol className="mb-5 flex gap-1 overflow-x-auto pb-1 text-[11px] font-semibold uppercase tracking-wide">
        {flow.map((s, i) => (
          <li key={s} className={`flex-1 whitespace-nowrap rounded-md px-2 py-1.5 text-center ${
            i === currentIdx ? "bg-navy text-white" : i < currentIdx ? "bg-baby text-navy" : "bg-white text-ink-muted ring-1 ring-ink-line"}`}>
            {STATUS_LABEL[s]}
          </li>
        ))}
      </ol>

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start">
        <div className="contents lg:block lg:space-y-4">
          <Card title="Item at intake" className="order-1 lg:order-none">
            <p className="text-[15px]">{wo.item_description}</p>
            <p className="mt-2 text-sm text-ink-muted"><span className="font-semibold text-navy">Condition: </span>{wo.intake_condition}</p>
            <dl className="mt-3 grid grid-cols-2 gap-y-1.5 text-sm">
              <dt className="text-ink-muted">Assigned</dt><dd className="text-right font-semibold">{detail.assigned?.full_name ?? "Unassigned"}</dd>
              <dt className="text-ink-muted">Target pickup</dt>
              <dd className={`text-right font-semibold ${wo.target_date && wo.target_date < today && wo.status !== "closed" ? "text-rose-text" : ""}`}>{formatDate(wo.target_date)}</dd>
              {wo.shopify_order_ref && (<><dt className="text-ink-muted">Shopify order</dt><dd className="text-right font-semibold">{wo.shopify_order_ref}</dd></>)}
              {wo.picked_up_at && (<><dt className="text-ink-muted">Picked up</dt><dd className="text-right font-semibold">{formatDateTime(wo.picked_up_at)}</dd></>)}
            </dl>
            {wo.notes && <p className="mt-3 rounded-lg bg-cream px-3 py-2 text-sm">{wo.notes}</p>}
          </Card>

          <Card title="Intake photos & files" className="order-2 lg:order-none">
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {photos.map((p) => (
                <a key={p.id} href={`/api/files/${p.id}`} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-lg bg-cream-200">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/files/${p.id}`} alt={p.file_name} className="h-full w-full object-cover" />
                </a>
              ))}
              {wo.status !== "closed" && <PhotoUploader workOrderId={wo.id} failed={failed} />}
            </div>
            {docs.length > 0 && (
              <ul className="mt-3 space-y-1.5">
                {docs.map((d) => (
                  <li key={d.id} className="flex items-center justify-between rounded-lg bg-cream px-3 py-2 text-sm">
                    <a href={`/api/files/${d.id}`} target="_blank" rel="noreferrer" className="font-semibold hover:underline">📄 {d.file_name}</a>
                    <span className="text-xs text-ink-muted">{d.uploaded_name} · {relativeDay(d.uploaded_at ?? d.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-xs text-ink-muted">Private · Also visible in customer history · Photos and appraisal PDFs up to 25 MB</p>
          </Card>

          <Card title="Next step" className="order-5 lg:order-none">
            <div className="flex flex-wrap gap-2">
              {wo.status === "intake" && (
                <>
                  <StepButton workOrderId={wo.id} step="send_to_jeweler">Send to jeweler for quote</StepButton>
                  <StepButton workOrderId={wo.id} step="start_no_quote" className="btn-secondary">Start without quote (e.g. cleaning)</StepButton>
                </>
              )}
              {wo.status === "needs_quote" && <p className="text-sm text-ink-muted">Waiting for the jeweler to enter the price, scope and turnaround.</p>}
              {wo.status === "ready_to_send" && <p className="text-sm text-ink-muted">Customer relations: copy the quote into Clientbook, then mark it sent.</p>}
              {wo.status === "awaiting_approval" && <p className="text-sm text-ink-muted">Waiting on the customer. Record their answer in the quote panel.</p>}
              {wo.status === "in_progress" && <StepButton workOrderId={wo.id} step="ready_for_pickup">Mark ready for pickup</StepButton>}
              {wo.status === "ready_for_pickup" && <StepButton workOrderId={wo.id} step="picked_up">Customer picked up · close job</StepButton>}
              {wo.status === "closed" && (
                <p className="text-sm text-ink-muted">
                  Closed{wo.closed_reason ? ` (${wo.closed_reason.replace(/_/g, " ")})` : ""}.
                </p>
              )}
              {wo.status === "closed" && staff.role === "admin" && <StepButton workOrderId={wo.id} step="reopen" className="btn-secondary">Reopen</StepButton>}
              {wo.status !== "closed" && wo.status !== "ready_for_pickup" && (
                <StepButton workOrderId={wo.id} step="cancel" className="btn-secondary ml-auto" confirmText="Cancel this job?">Cancel job</StepButton>
              )}
            </div>
          </Card>

          <Card title="Job details" className="order-6 lg:order-none">
            <ActionForm action={updateWorkOrderAction.bind(null, wo.id)} successText="Saved." className="grid gap-3 sm:grid-cols-2">
              <Field label="Assigned to">
                <select name="assigned_to" defaultValue={wo.assigned_to ?? ""} className="input">
                  <option value="">Unassigned</option>
                  {staffList.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                </select>
              </Field>
              <Field label="Target date">
                <input type="date" name="target_date" defaultValue={wo.target_date ?? ""} className="input" />
              </Field>
              <Field label="Shopify order # or link" className="sm:col-span-2">
                <input name="shopify_order_ref" defaultValue={wo.shopify_order_ref ?? ""} placeholder="#1187 or https://admin.shopify.com/…" className="input" />
              </Field>
              <Field label="Notes" className="sm:col-span-2">
                <textarea name="notes" defaultValue={wo.notes} rows={3} className="input" />
              </Field>
              <div className="sm:col-span-2"><SubmitButton className="btn-secondary">Save details</SubmitButton></div>
            </ActionForm>
          </Card>

          <Card title="Vendor emails (Gmail)" className="order-7 lg:order-none">
            {emailLinks.length > 0 ? (
              <ul className="mb-3 space-y-1.5">
                {emailLinks.map((e) => (
                  <li key={e.id} className="rounded-lg bg-cream px-3 py-2 text-sm">
                    <a href={e.url} target="_blank" rel="noreferrer" className="font-semibold hover:underline">{e.subject} ↗</a>
                    <div className="text-xs text-ink-muted">{e.vendor ?? "Vendor"} · linked {relativeDay(e.created_at)}</div>
                  </li>
                ))}
              </ul>
            ) : <p className="mb-3 text-sm text-ink-muted">No vendor threads linked. Conversations stay in Gmail; paste the thread link here.</p>}
            <ActionForm action={addEmailLinkAction.bind(null, wo.id)} resetOnSuccess className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input name="url" placeholder="https://mail.google.com/…" className="input" required />
              <input name="subject" placeholder="Subject or vendor" className="input" />
              <SubmitButton className="btn-secondary">Link</SubmitButton>
            </ActionForm>
          </Card>
        </div>

        <div className="contents lg:block lg:space-y-4">
          <Card className="order-3 lg:order-none" title={<h2 className="h-display text-2xl">Jeweler&apos;s quote</h2>}
            action={latest ? <Pill tone="slate">Version {latest.version}</Pill> : null}>
            {!wo.requires_quote && !latest && <p className="text-sm text-ink-muted">This job doesn&apos;t need a quote.</p>}
            {latest && (
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <div className="font-serif text-4xl">{formatPrice(latest.price)}</div>
                  <QuotePill status={latest.status} />
                </div>
                <p className="mt-1 text-sm">{latest.scope}</p>
                <p className="text-sm text-ink-muted">Turnaround: {latest.turnaround}</p>
                <p className="mt-1 text-xs text-ink-muted">
                  Entered by {latest.created_name} · {relativeDay(latest.created_at)}
                  {latest.sent_at && <> · Sent by {latest.sent_name} {relativeDay(latest.sent_at)}</>}
                  {latest.decided_at && <> · {latest.status === "approved" ? "Approved" : "Declined"} (recorded by {latest.decided_name}) {relativeDay(latest.decided_at)}</>}
                </p>
                {latest.decision_note && <p className="mt-1 text-xs italic text-ink-muted">“{latest.decision_note}”</p>}
                {latest.follow_up_date && latest.status === "sent" && (
                  <p className={`mt-1 text-xs font-semibold ${latest.follow_up_date <= today ? "text-rose-text" : "text-ink-muted"}`}>
                    Follow up {latest.follow_up_date === today ? "today" : formatDate(latest.follow_up_date)}
                  </p>
                )}

                {(latest.status === "ready_to_send" || latest.status === "sent") && (
                  <div className="mt-4 space-y-3">
                    <CopyQuoteButton text={clientbookQuoteText({
                      firstName: customer.first_name, workOrderNumber: wo.number, title: wo.title,
                      price: latest.price, scope: latest.scope, turnaround: latest.turnaround, version: latest.version,
                    })} />
                    <p className="text-xs text-ink-muted">Sends the jeweler&apos;s price exactly as entered. No markup is added.</p>
                  </div>
                )}

                {isCR && latest.status === "ready_to_send" && (
                  <ActionForm action={markQuoteSentAction.bind(null, wo.id, latest.id)} className="mt-4 space-y-2 rounded-lg bg-cream p-3">
                    <div className="text-sm font-semibold">After you send it in Clientbook</div>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Sent via">
                        <select name="via" className="input" defaultValue="clientbook">
                          <option value="clientbook">Clientbook text</option>
                          <option value="in_store">In store</option>
                          <option value="phone">Phone call</option>
                        </select>
                      </Field>
                      <Field label="Follow up on">
                        <input type="date" name="follow_up_date" defaultValue={addDays(today, 2)} className="input" />
                      </Field>
                    </div>
                    <SubmitButton className="btn-soft w-full">Mark quote sent</SubmitButton>
                  </ActionForm>
                )}

                {isCR && latest.status === "sent" && (
                  <>
                    <ActionForm action={recordDecisionAction.bind(null, wo.id, latest.id)} className="mt-4 space-y-2 rounded-lg bg-cream p-3">
                      <div className="text-sm font-semibold">Record the customer&apos;s answer</div>
                      <Field label="Note (optional)">
                        <input name="note" placeholder="e.g. Approved by text" className="input" />
                      </Field>
                      <Field label="If declined">
                        <select name="after_decline" className="input" defaultValue="revise">
                          <option value="revise">Send back to jeweler for a revised quote</option>
                          <option value="close">Close the job</option>
                          <option value="wait">Leave it open for now</option>
                        </select>
                      </Field>
                      <div className="grid grid-cols-2 gap-2">
                        <SubmitButton className="btn-primary" name="decision" value="approved">Approved</SubmitButton>
                        <SubmitButton className="btn-danger" name="decision" value="declined">Declined</SubmitButton>
                      </div>
                    </ActionForm>
                    <ActionForm action={setFollowUpAction.bind(null, wo.id, latest.id)} successText="Follow-up saved." className="mt-2 flex items-end gap-2">
                      <Field label="Change follow-up date" className="flex-1">
                        <input type="date" name="follow_up_date" defaultValue={latest.follow_up_date ?? ""} className="input" />
                      </Field>
                      <SubmitButton className="btn-secondary">Save</SubmitButton>
                    </ActionForm>
                  </>
                )}
              </div>
            )}

            {canQuote && (
              <details className="mt-4 rounded-lg border border-ink-line p-3" open={!latest || wo.status === "needs_quote"}>
                <summary className="cursor-pointer text-sm font-semibold">
                  {latest ? `Revise quote (creates version ${latest.version + 1})` : "Enter quote"}
                </summary>
                <ActionForm action={createQuoteAction.bind(null, wo.id)} resetOnSuccess className="mt-3 space-y-2">
                  <Field label="Customer price (exact, as the customer will see it)">
                    <input name="price" inputMode="decimal" placeholder="145.00" className="input font-serif text-2xl" required />
                  </Field>
                  <Field label="Scope">
                    <textarea name="scope" rows={2} placeholder="Retip one prong and check stone security." className="input" required />
                  </Field>
                  <Field label="Turnaround">
                    <input name="turnaround" placeholder="1 week" className="input" required />
                  </Field>
                  <SubmitButton>{latest ? "Save as new version" : "Submit quote"}</SubmitButton>
                  {latest && <p className="text-xs text-ink-muted">Earlier versions are kept exactly as they were sent.</p>}
                </ActionForm>
              </details>
            )}

            {quotes.length > 1 && (
              <div className="mt-4">
                <div className="label">Earlier versions</div>
                <ul className="space-y-1.5">
                  {quotes.slice(1).map((q) => (
                    <li key={q.id} className="rounded-lg bg-cream px-3 py-2 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">v{q.version} · {formatPrice(q.price)}</span>
                        <QuotePill status={q.status} />
                      </div>
                      <div className="text-xs text-ink-muted">{q.scope}</div>
                      <div className="text-xs text-ink-muted">
                        {q.created_name} {formatDateTime(q.created_at)}{q.sent_at ? ` · sent by ${q.sent_name} ${formatDateTime(q.sent_at)}` : ""}
                        {q.decision_note ? ` · “${q.decision_note}”` : ""}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          {appointments.length > 0 && (
            <Card title="Appointments" className="order-8 lg:order-none">
              <ul className="space-y-1.5 text-sm">
                {appointments.map((a) => (
                  <li key={a.id} className={a.canceled_at ? "text-ink-muted line-through" : ""}>
                    {formatDateTime(a.starts_at)} · {APPT_LABEL[a.kind]}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card title="Job history" className="order-4 lg:order-none">
            <ol className="ml-1 space-y-2.5 border-l border-ink-line pl-4">
              {activity.map((a) => (
                <li key={a.id} className="text-sm">
                  <div>{a.summary}</div>
                  <div className="text-xs text-ink-muted">{a.actor_name ?? "System"} · {relativeDay(a.occurred_at)}</div>
                </li>
              ))}
            </ol>
            <p className="mt-3 text-xs text-ink-muted">History is written by the database and can&apos;t be edited. Customer: {customerName(customer)}.</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
