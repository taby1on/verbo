import type { Metadata } from "next";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource-variable/dm-sans/wght.css";
import "@fontsource-variable/noto-sans-sc";
import "./studio.css";
import { LocaleProvider } from "../components/i18n";

export const metadata: Metadata = { title: "Offset Studio · After Hours", description: "设备动效工作台", icons:{icon:"/shell/top-img.svg"} };

export default function RootLayout({children}: {children: React.ReactNode}) {
  return <html lang="zh-CN"><body><LocaleProvider>{children}</LocaleProvider></body></html>;
}
