import { Roboto_Mono } from "next/font/google";
import { siteMetadata } from "@/lib/identity";
import "@/components/landing/landing.css";
import "@/components/site/site.css";
import { SessionProvider } from "@/components/site/useSession";

const mono = Roboto_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata = siteMetadata;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={mono.variable} suppressHydrationWarning>
      <head>
        {/* Before paint: hide reveal targets only when JavaScript can reveal them again. */}
        <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('has-motion')" }} />
      </head>
      <body><SessionProvider>{children}</SessionProvider></body>
    </html>
  );
}
