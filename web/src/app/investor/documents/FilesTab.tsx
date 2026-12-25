import { SortBar, SortedItems } from '@/components/portal-ui/SortedList';
import { door } from '@/server/door';
import { when } from '@/features/agreement/model';
import { DocumentList, DocumentRow } from '@/components/portal-ui';
import { DOCS, fileKindWords } from '@/features/app-words/investor';


// Documents > Your files: your signed agreement, schedules and notices, each one a download (before r27 the Profile
// listed their names with no link).
export async function FilesTab({ userId }: { userId: string }) {
  const docs = await door<Array<{ id: string; kind: string; title: string | null; created_at: string }>>(userId, 'investor_read', 'documents').catch(() => []);
  if (!docs.length) return <div className="pt-empty" data-testid="investor-files-empty"><p className="d4">{DOCS.filesEmptyTitle}</p><p className="muted">{DOCS.filesEmptyBody}</p></div>;
  return (
    <><SortBar list="investor-files" rows={docs} /><DocumentList testId="investor-files" label={DOCS.filesLabel}>
      <SortedItems list="investor-files" rows={docs}>{(d) => <DocumentRow key={d.id} external href={`/investor/documents/${d.id}`} badge={DOCS.badgePdf} title={d.title ?? fileKindWords(d.kind)} meta={<><span>{fileKindWords(d.kind)}</span><span>{when(d.created_at, false)}</span></>} />}</SortedItems>
    </DocumentList></>
  );
}
