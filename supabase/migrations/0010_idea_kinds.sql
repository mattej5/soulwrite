-- Ideas (docs/specs/11-ideas.md): Hook joins the fragment kinds; Post and Article are ideas for a whole new piece.
alter table ideas drop constraint ideas_kind_check;
alter table ideas add constraint ideas_kind_check check (kind in ('line', 'hook', 'scene', 'twist', 'image', 'post', 'article'));
