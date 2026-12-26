import { cn } from "@/lib/cn";

/**
 * Something that has not come yet, in brown paper and tied up. In the colours of the boxes in the chronicle, by day and by night the same. It fills whatever
 * place it is given: the string goes round it, and only the bow keeps its shape.
 */
export function Parcel({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("relative block overflow-hidden bg-[#d9bd8f]", className)}>
      {/* A fold of the paper, and the light on it */}
      <span className="absolute inset-0 bg-[linear-gradient(118deg,#fff3dc55_0_34%,#0000_34.4%),linear-gradient(#0000_62%,#7a4a1c26)]" />
      <span className="absolute inset-y-0 left-1/2 w-[5%] min-w-0.5 -translate-x-1/2 bg-[#c73f26]" />
      <span className="absolute inset-x-0 top-1/2 h-[5%] min-h-0.5 -translate-y-1/2 bg-[#c73f26]" />
      <svg viewBox="0 0 48 30" className="absolute top-1/2 left-1/2 w-[46%] max-w-14 -translate-x-1/2 -translate-y-[62%]">
        <path d="M23 17Q8 29 12 30L18 27.5L19 30Q24 24 24.5 18Z" fill="#a93220" />
        <path d="M25 17Q40 29 36 30L30 27.5L29 30Q24 24 23.5 18Z" fill="#a93220" />
        <path d="M23 15C12 1 1 3 3.5 11C6 19 16 18 23 16Z" fill="#c73f26" />
        <path d="M25 15C36 1 47 3 44.5 11C42 19 32 18 25 16Z" fill="#c73f26" />
        <path d="M20 14.5C14 7.5 8 7.5 8.5 11C9 14.5 15 15.500 20 15.2Z" fill="#a93220" />
        <path d="M28 14.500C34 7.5 40 7.5 39.500 11C39 14.5 33 15.5 28 15.200Z" fill="#a93220" />
        <rect x="20" y="11" width="8" height="8.4" rx="2.6" fill="#dd5a3a" />
      </svg>
    </span>
  );
}
