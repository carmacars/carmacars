// REQ-085: the quiet blog every brand configures. Types shared by the lint, the link planner, the pipeline and the store.

/** A business a post may link to. `topics` are the subjects where a link helps a reader; a post links only when it shares one. */
export interface LinkTarget {
  key: string;
  name: string;
  /** The page a link goes to: an absolute https URL on the target's own domain. */
  url: string;
  topics: readonly string[];
  /** Descriptive anchors the writer may use. The brand name and the bare domain are always allowed. */
  anchors: readonly string[];
}

/** A voice, not a person: how a post sounds. The public byline is the team's, never an invented human with a history. */
export interface Persona {
  id: string;
  /** Shown to readers, for instance "The CleanGuys crew". */
  byline: string;
  /** Plain instructions to the model: tone, sentence habits, what this voice likes to open with. */
  voice: string;
}

/** One post idea with the only facts the post may state. */
export interface Topic {
  id: string;
  title: string;
  /** What the post is about, in one or two lines. */
  brief: string;
  /** Subjects, matched against LinkTarget.topics. */
  tags: readonly string[];
  /** Every figure, rule and name the post may state. Numbers outside this list fail the lint. */
  facts: readonly string[];
}

export interface BlogConfig {
  brandSlug: string;
  brandName: string;
  /** https origin of this site, no trailing slash. */
  origin: string;
  /** Where the posts live. Not in any menu: a quiet footer link and the sitemap only. */
  basePath: string;
  personas: readonly Persona[];
  topics: readonly Topic[];
  targets: readonly LinkTarget[];
  /** Words and phrases this brand never writes (its own side rules, such as a supply side that stays discreet). */
  bannedTerms?: readonly string[];
  /** One new post at most this often. Default 3 days. */
  cadenceDays?: number;
  /** At most this many links to other businesses in one post. Default 3, never above 4. */
  maxLinks?: number;
}

export type PostStatus = 'draft' | 'published';
export interface Post {
  slug: string;
  title: string;
  description: string;
  bodyMd: string;
  topicId: string;
  personaId: string;
  tags: readonly string[];
  status: PostStatus;
  /** Addresses of the other businesses linked in the body. */
  links: readonly string[];
  publishedAt: string | null;
  updatedAt: string;
  /** seed = written by hand and shipped in the repo; pipeline = written by the server's model. */
  source: 'seed' | 'pipeline';
}

export interface BlogStore {
  list(o?: { status?: PostStatus }): Promise<Post[]>;
  get(slug: string): Promise<Post | null>;
  save(p: Post): Promise<void>;
}
