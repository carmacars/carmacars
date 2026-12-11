import { redirect } from 'next/navigation';

// REQ-984 (merge pages before adding): the Inbox (REQ-698) is now Messages, which lists the same conversations and leads.
export default function AdminInbox() { redirect('/admin/messages'); }
