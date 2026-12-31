import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Props = { title: string; action?: React.ReactNode; className?: string; children: React.ReactNode };

/** A bordered box with its title above a line. */
export function Panel({ title, action, className, children }: Props) {
  return (
    <Card className="border ring-0">
      <CardHeader className="items-center border-b">
        <CardTitle className="self-center">
          <h2 className="label-mono">{title}</h2>
        </CardTitle>
        {action && <CardAction className="row-span-1 self-center">{action}</CardAction>}
      </CardHeader>
      <CardContent className={className}>{children}</CardContent>
    </Card>
  );
}
