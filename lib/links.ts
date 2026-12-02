// Quick links to the tools that stay in place in version one. These are plain links:
// the prototype does not connect to or read from any of these accounts.
export function quickLinks() {
  return [
    { href: process.env.LINK_CLIENTBOOK ?? "https://dashboard.clientbook.com/", label: "Clientbook messages" },
    { href: process.env.LINK_GMAIL ?? "https://mail.google.com/", label: "Gmail / vendors" },
    { href: process.env.LINK_SHOPIFY ?? "https://admin.shopify.com/", label: "Shopify orders" },
  ];
}
