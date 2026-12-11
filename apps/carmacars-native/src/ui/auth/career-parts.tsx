import { Text } from 'react-native';
import { CAREER } from '@/logic/auth/shared-auth';
import { space, type } from '@/theme';
import { Appear, H1 } from '@/ui/kit';
import { InlineLink } from './parts';

/** A candidate's link that is not valid (or closed): the site's heading, sentence and Open roles. */
export function BadLink({ title = CAREER.invalidTitle, body = CAREER.invalidBody }: { title?: string; body?: string }) {
  return (
    <Appear>
      <H1>{title}</H1>
      <Text style={[type.body, { marginBottom: space.md }]}>{body}</Text>
      <Text style={type.body}><InlineLink label={CAREER.openRoles} to="/careers" /></Text>
    </Appear>
  );
}
