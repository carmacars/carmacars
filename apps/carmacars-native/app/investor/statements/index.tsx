import { Redirect } from 'expo-router';

// /investor/statements is the Statements tab of Documents, as on the website.
export default function Statements() {
  return <Redirect href={'/investor/documents' as never} />;
}
