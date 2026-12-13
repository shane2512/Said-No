import DocsPage from "@/components/site/DocsPage";
import packageInfo from "../../../package.json";

export const metadata = { title: "Docs | Said-No", description: "Set up Said-No, check Arc sends, save Morse/Walrus refusals, and troubleshoot the memory flow." };

export default function Page() {
  return <DocsPage version={packageInfo.version} />;
}
