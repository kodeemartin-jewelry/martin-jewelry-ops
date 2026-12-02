import Link from "next/link";
import { requireStaffPage } from "@/lib/auth";
import { withStaff } from "@/lib/db";
import { getCustomer, listCustomers } from "@/lib/services/customers";
import { listStaff } from "@/lib/services/work-orders";
import { addDays, customerName, todayInStore } from "@/lib/format";
import { Card, Field, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { createCustomerAction, createWorkOrderAction } from "@/app/actions";
import { JobTypeFields } from "./job-type-fields";

export const metadata = { title: "New work order" };

export default async function NewWorkOrder({ searchParams }: { searchParams: Promise<{ customer?: string; q?: string; lead?: string }> }) {
  const staff = await requireStaffPage();
  const sp = await searchParams;
  const customerId = /^[0-9a-f-]{36}$/i.test(sp.customer ?? "") ? sp.customer! : null;
  const [customer, matches, staffList] = await withStaff(staff.id, (tx) => Promise.all([
    customerId ? getCustomer(tx, customerId) : Promise.resolve(null),
    !customerId && sp.q ? listCustomers(tx, sp.q) : Promise.resolve([]),
    listStaff(tx),
  ]));
  const today = todayInStore();

  if (!customer) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader eyebrow="New work order · step 1 of 2" title="Find or add the customer" />
        <Card>
          <form className="flex gap-2">
            <input name="q" defaultValue={sp.q ?? ""} placeholder="Name, phone, or email" className="input" autoFocus />
            <button className="btn-primary">Find</button>
          </form>
          {sp.q && (
            <ul className="mt-3 divide-y divide-ink-line">
              {matches.length === 0 && <li className="py-3 text-sm text-ink-muted">No customer found. Add them below.</li>}
              {matches.map((c) => (
                <li key={c.id}>
                  <Link href={`/work-orders/new?customer=${c.id}`} className="flex items-center justify-between py-3 hover:bg-baby-50">
                    <span>
                      <span className="font-semibold">{customerName(c)}</span>
                      <span className="block text-sm text-ink-muted">{[c.phone, c.email].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="text-sm font-semibold">Use ›</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="New customer" className="mt-4">
          <ActionForm action={createCustomerAction} className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="then" value="work-order" />
            <Field label="First name"><input name="first_name" required className="input" /></Field>
            <Field label="Last name"><input name="last_name" className="input" /></Field>
            <Field label="Phone"><input name="phone" type="tel" className="input" /></Field>
            <Field label="Email"><input name="email" type="email" className="input" /></Field>
            <div className="sm:col-span-2"><SubmitButton>Add customer and continue</SubmitButton></div>
          </ActionForm>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="New work order · step 2 of 2" title={`For ${customerName(customer)}`}
        subtitle={<Link href="/work-orders/new" className="underline">Change customer</Link>} />
      <Card>
        <ActionForm action={createWorkOrderAction} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="customer_id" value={customer.id} />
          {sp.lead && <input type="hidden" name="lead_id" value={sp.lead} />}
          <JobTypeFields />
          <Field label="Item description" className="sm:col-span-2">
            <textarea name="item_description" rows={2} required className="input" placeholder="14K yellow gold solitaire, round center stone" />
          </Field>
          <Field label="Condition at intake" className="sm:col-span-2">
            <textarea name="intake_condition" rows={2} required className="input" placeholder="Worn prong at 2 o'clock; light scratches on band" />
          </Field>
          <Field label="Assign to">
            <select name="assigned_to" className="input" defaultValue={staffList.find((s) => s.role === "jeweler")?.id}>
              <option value="">Unassigned</option>
              {staffList.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
            </select>
          </Field>
          <Field label="Target date">
            <input type="date" name="target_date" defaultValue={addDays(today, 7)} className="input" />
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <textarea name="notes" rows={2} className="input" />
          </Field>
          <Field label="Shopify order # (optional)" className="sm:col-span-2">
            <input name="shopify_order_ref" className="input" placeholder="Only if a deposit or sale was rung up in Shopify" />
          </Field>
          <div className="sm:col-span-2"><SubmitButton>Create work order</SubmitButton></div>
        </ActionForm>
      </Card>
    </div>
  );
}
