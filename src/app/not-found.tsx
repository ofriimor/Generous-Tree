import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <p className="text-6xl font-bold text-green">404</p>
      <h1 className="mt-4 text-xl font-semibold">העמוד לא נמצא</h1>
      <Link href="/" className="mt-6 inline-flex h-11 items-center rounded-2xl bg-green px-5 font-medium text-white">
        חזרה לבית
      </Link>
    </main>
  );
}
