import { Skeleton } from "@/components/ui/primitives";

export default function Loading() {
  return (
    <div className="space-y-5 pt-2 lg:pt-0" aria-busy="true" aria-label="טוען">
      <Skeleton className="h-9 w-64" />
      <div className="grid gap-5 lg:grid-cols-5">
        <Skeleton className="h-64 rounded-[28px] lg:col-span-3" />
        <Skeleton className="h-64 rounded-[28px] lg:col-span-2" />
      </div>
      <Skeleton className="h-72 rounded-[28px]" />
    </div>
  );
}
