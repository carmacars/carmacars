import { Redirect } from 'expo-router';

// /investors on the site is the investor sign-in page; in the app, sign-in is its own screen, then the Investments tab.
export default function Investors() {
  return <Redirect href="/sign-in" />;
}
