import './globals.css';

export const metadata = { title: 'Tailwind :has() Performance' };

export default function Layout({ children }) {
  return (
    <html lang="en">
      <body className="bg-gray-50 text-gray-900 antialiased">{children}</body>
    </html>
  );
}
