import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { openExternal } from '@/lib/links';
import { cn } from '@/lib/utils';

export interface InvoiceItem {
  id: string;
  date: string;
  amount: string;
  status: 'paid' | 'refunded' | 'open' | 'void';
  invoiceUrl?: string;
  description?: string;
}

export interface InvoiceHistoryProps {
  className?: string;
  title?: string;
  description?: string;
  invoices: InvoiceItem[];
  onDownload?: (invoiceId: string) => void;
}

function statusBadge(status: InvoiceItem['status']) {
  switch (status) {
    case 'paid':
      return <Badge variant="secondary">Paid</Badge>;
    case 'refunded':
      return <Badge variant="secondary">Refunded</Badge>;
    case 'open':
      return <Badge variant="outline">Open</Badge>;
    case 'void':
      return <Badge variant="outline">Void</Badge>;
  }
}

export function InvoiceHistory({
  className,
  title = 'Billing history',
  description,
  invoices,
  onDownload,
}: InvoiceHistoryProps) {
  return (
    <div className={cn('space-y-2', className)}>
      {(title || description) && (
        <div className="space-y-0.5">
          {title && <h3 className="text-xs font-medium">{title}</h3>}
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Date</TableHead>
            <TableHead>Description</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead className="text-right">Status</TableHead>
            <TableHead className="text-right">Receipt</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {invoices.length === 0 && (
            <TableRow>
              <TableCell colSpan={5} className="py-5 text-center text-xs text-muted-foreground">
                No invoices yet
              </TableCell>
            </TableRow>
          )}
          {invoices.map((invoice) => (
            <TableRow key={invoice.id}>
              <TableCell className="text-xs text-muted-foreground">{invoice.date}</TableCell>
              <TableCell className="max-w-[260px] truncate text-xs" title={invoice.description}>
                {invoice.description || 'Invoice'}
              </TableCell>
              <TableCell className="text-right font-mono text-xs">{invoice.amount}</TableCell>
              <TableCell className="text-right">{statusBadge(invoice.status)}</TableCell>
              <TableCell className="text-right">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    invoice.invoiceUrl
                      ? void openExternal(invoice.invoiceUrl)
                      : onDownload?.(invoice.id)
                  }
                >
                  Download
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
