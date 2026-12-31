import { Alert, AlertDescription } from "@/components/ui/alert";

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <Alert variant="destructive" className="border-destructive">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
