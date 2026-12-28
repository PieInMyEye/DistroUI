import { FileText, Globe2 } from 'lucide-react';
import { cn } from '../lib/utils';
import { Tabs, TabsList, TabsTrigger } from './ui/tabs';

export type PreviewMode = 'web' | 'pdf';

interface PreviewModeToggleProps {
  value: PreviewMode;
  onChange: (mode: PreviewMode) => void;
  pdfAvailable?: boolean;
  className?: string;
}

/**
 * Shared, keyboard-accessible Web/PDF switch for record and letter details.
 * Tabs are used deliberately: each choice changes the visible pane, and the
 * active blue state makes the current mode obvious at a glance.
 */
export default function PreviewModeToggle({
  value,
  onChange,
  pdfAvailable = true,
  className,
}: PreviewModeToggleProps) {
  return (
    <Tabs
      value={value}
      onValueChange={(next) => {
        if (next === 'web' || next === 'pdf') onChange(next);
      }}
      className={cn('shrink-0', className)}
    >
      <TabsList
        aria-label="Preview mode"
        className="h-8 gap-0.5 rounded-full bg-bar p-[3px]"
      >
        <TabsTrigger
          value="web"
          className={cn(
            'h-[26px] rounded-full px-2.5 text-[12px]',
            'data-[state=active]:font-semibold data-[state=active]:text-primary',
          )}
        >
          <Globe2 size={13} aria-hidden="true" /> Web
        </TabsTrigger>
        <TabsTrigger
          value="pdf"
          disabled={!pdfAvailable}
          title={pdfAvailable ? 'Preview the local PDF' : 'No local PDF available'}
          className={cn(
            'h-[26px] rounded-full px-2.5 text-[12px]',
            'data-[state=active]:font-semibold data-[state=active]:text-primary',
          )}
        >
          <FileText size={13} aria-hidden="true" /> PDF
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
