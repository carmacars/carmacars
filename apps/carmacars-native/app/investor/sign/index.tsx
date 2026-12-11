import { Redirect } from 'expo-router';

// /investor/sign is the Documents to sign tab of Documents, as on the website.
export default function SignList() {
  return <Redirect href={'/investor/documents?tab=sign' as never} />;
}
