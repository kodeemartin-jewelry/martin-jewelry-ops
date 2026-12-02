import { requireStaffPage } from "@/lib/auth";
import { Card, Field, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { createCustomerAction } from "@/app/actions";

export const metadata = { title: "New customer" };

export default async function NewCustomer() {
  await requireStaffPage();
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader eyebrow="Clients" title="New customer" />
      <Card>
        <ActionForm action={createCustomerAction} className="grid gap-3 sm:grid-cols-2">
          <Field label="First name"><input name="first_name" required className="input" /></Field>
          <Field label="Last name"><input name="last_name" className="input" /></Field>
          <Field label="Phone"><input name="phone" type="tel" className="input" /></Field>
          <Field label="Email"><input name="email" type="email" className="input" /></Field>
          <Field label="Notes" className="sm:col-span-2"><textarea name="notes" rows={2} className="input" /></Field>
          <div className="sm:col-span-2"><SubmitButton>Add customer</SubmitButton></div>
        </ActionForm>
      </Card>
    </div>
  );
}
