import { Placeholder } from '@/components/placeholder';

export default function Projects() {
  return (
    <Placeholder
      title="Projects"
      spec="04-screens.md (Projects)"
      links={[
        { label: 'New project', href: '/project/new' },
        { label: 'Open a sample workspace', href: '/project/sample' },
      ]}
    />
  );
}
