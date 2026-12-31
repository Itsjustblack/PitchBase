import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { Separator } from "@/components/ui/separator";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 flex-col">
      <div className="grid min-h-dvh flex-1 justify-center p-2 lg:grid-cols-2">
        {/* The panel is decoration, so it goes once there is no room for it. */}
        <div className="relative order-2 hidden h-full rounded-none bg-primary text-primary-foreground lg:flex">
          <div className="absolute top-10 space-y-3 px-10">
            <Brand size="lg" />
            <p className="max-w-md text-sm text-primary-foreground/70">Write a client proposal from the notes you took on the call, then get it signed off before a word of it leaves the building.</p>
          </div>

          <div className="absolute bottom-10 flex w-full max-w-3xl justify-between px-10">
            <div className="flex-1 space-y-1">
              <h2 className="font-medium">New here?</h2>
              <p className="text-sm text-primary-foreground/70">Your invite email holds the link. Open it to pick a password and join your team.</p>
            </div>
            <Separator orientation="vertical" className="mx-3 h-auto! bg-primary-foreground/20" />
            <div className="flex-1 space-y-1">
              <h2 className="font-medium">Locked out?</h2>
              <p className="text-sm text-primary-foreground/70">Use Forgot password. We email a fresh link that works once.</p>
            </div>
          </div>
        </div>

        <div className="relative order-1 flex h-full flex-col">
          <div className="flex items-center justify-between gap-4 px-6 py-5 lg:px-10">
            <div className="lg:invisible">
              <Brand />
            </div>
            <ThemeToggle />
          </div>

          <div className="mx-auto flex w-full flex-1 flex-col justify-center px-4 py-8 sm:w-87.5 sm:px-0">{children}</div>

          <div className="flex items-center justify-between gap-4 px-6 py-5 text-sm text-muted-foreground lg:px-10">
            <span>&copy; {new Date().getFullYear()} Pitch Base</span>
            <span>Invite only</span>
          </div>
        </div>
      </div>
    </main>
  );
}
