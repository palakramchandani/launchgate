import { GenerateForm } from "./GenerateForm.tsx";

export default async function Page({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const { app } = await searchParams;
  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <p><a className="text-blue-700 underline" href="/">All guides</a></p>
      <h1 className="mt-3 text-3xl font-bold">Generate a guide</h1>
      <p className="mt-2 text-neutral-600">An agent reads the provider's public pages and writes a guide. It never signs in or submits anything.</p>
      <GenerateForm initial={typeof app === "string" ? app.slice(0, 100) : ""} />
    </main>
  );
}
