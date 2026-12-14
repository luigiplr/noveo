import "@fontsource-variable/inter-tight";
import "@fontsource-variable/fraunces";
import "./globals.css";

export const metadata = {
  title: "Tally",
  description: "Invoices and payments for small studios.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
