import { notFound } from "next/navigation";
import { App } from "@/App";
import { MODULES, isModule } from "@/lib/modules";

export const dynamicParams = false;

export function generateStaticParams() {
  return [{ module: [] }, ...MODULES.map((m) => ({ module: [m.id] }))];
}

export default async function Page({ params }: { params: Promise<{ module?: string[] }> }) {
  const id = (await params).module?.[0] ?? "dashboard";
  if (!isModule(id)) notFound();
  return <App initialModule={id} />;
}
