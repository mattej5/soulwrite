import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { createContext, useContext, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Dialog, Field, Icon, IconButton, icons } from '@/components/ui';
import { kindLabel, pickImage, uploadImage, useImageUrl, type Picked } from '@/lib/images';
import { loadSpot } from '@/lib/resume';
import { colors, fonts, radius, space } from '@/lib/theme';
import type { ImageKind, StoryImage } from '@/lib/types';
import { useWorkspace } from '@/lib/workspace';

type PictureProps = {
  path: string;
  alt: string;
  width?: number | null;
  height?: number | null;
  fit?: 'contain' | 'cover';
  style?: object;
};

// A stored image, sized by its own ratio so the list does not jump when it loads.
export function Picture({ path, alt, width, height, fit = 'contain', style }: PictureProps) {
  const url = useImageUrl(path);
  const ratio = width && height ? width / height : 4 / 3;
  return (
    <View style={[styles.frame, { aspectRatio: ratio }, style]}>
      {url ? <Image source={{ uri: url }} accessibilityLabel={alt} contentFit={fit} style={StyleSheet.absoluteFill} /> : null}
    </View>
  );
}

export function ImageViewer({ image, onClose }: { image: { path: string; alt: string; title?: string | null; width?: number | null; height?: number | null } | null; onClose: () => void }) {
  const url = useImageUrl(image?.path);
  return (
    <Modal visible={Boolean(image)} animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={styles.viewer}>
        <View style={styles.viewerBar}>
          <Text style={styles.viewerTitle} numberOfLines={1}>
            {image?.title ?? ''}
          </Text>
          <IconButton icon={icons.close} label="Close image" onPress={onClose} color={colors.paper} />
        </View>
        {url && image ? <Image source={{ uri: url }} accessibilityLabel={image.alt} contentFit="contain" style={{ flex: 1 }} /> : null}
        {image ? <Text style={styles.viewerAlt}>{image.alt}</Text> : null}
      </SafeAreaView>
    </Modal>
  );
}

// Pick a file, then ask for its description (required: it is read aloud and sent to the author's AI) and an optional title.
export function useAddImage(kind: ImageKind, sectionId: string | null, onAdded?: (img: StoryImage) => void) {
  const { project, images, addImage, deleteImage } = useWorkspace();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [title, setTitle] = useState('');
  const [alt, setAlt] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function start() {
    const p = await pickImage();
    if (!p) return;
    setPicked(p);
    setTitle('');
    setAlt('');
    setProblem(null);
  }

  async function save() {
    if (!picked || !project || !alt.trim() || busy) return;
    setBusy(true);
    try {
      const path = await uploadImage(project.id, picked);
      // One heading per chapter: the new one takes the old one's place.
      const old = kind === 'heading' ? images.find((i) => i.kind === 'heading' && i.section_id === sectionId) : null;
      if (old) await deleteImage(old.id);
      const img = await addImage({ kind, section_id: sectionId, path, title: title.trim() || null, alt: alt.trim(), width: picked.width, height: picked.height });
      if (img) {
        setPicked(null);
        onAdded?.(img);
      }
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not upload that image.');
    }
    setBusy(false);
  }

  const dialog = (
    <Dialog visible={Boolean(picked)} title={`Add ${kindLabel[kind].toLowerCase()} image`} onClose={() => !busy && setPicked(null)}>
      {picked ? <Image source={{ uri: picked.uri }} accessibilityLabel="Chosen image" contentFit="contain" style={styles.preview} /> : null}
      <Field label="Title (optional)" value={title} onChangeText={setTitle} placeholder={kind === 'reference' ? 'Map of the Reach' : ''} maxLength={200} />
      <Field label="Describe it" value={alt} onChangeText={setAlt} multiline maxLength={1000} placeholder="What the image shows, for screen readers and your AI." />
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      <View style={styles.actions}>
        <Button label="Cancel" kind="plain" onPress={() => setPicked(null)} disabled={busy} />
        <Button label={busy ? 'Adding…' : 'Add'} kind="primary" onPress={save} disabled={busy || !alt.trim()} />
      </View>
    </Dialog>
  );
  return { start, dialog };
}

export function EditImageDialog({ image, onClose }: { image: StoryImage | null; onClose: () => void }) {
  const { updateImage } = useWorkspace();
  return image ? <EditForm key={image.id} image={image} onClose={onClose} save={updateImage} /> : null;
}

function EditForm({ image, onClose, save }: { image: StoryImage; onClose: () => void; save: (id: string, patch: { title: string | null; alt: string }) => Promise<void> }) {
  const [title, setTitle] = useState(image.title ?? '');
  const [alt, setAlt] = useState(image.alt);
  return (
    <Dialog visible title="Image details" onClose={onClose}>
      <Field label="Title (optional)" value={title} onChangeText={setTitle} maxLength={200} />
      <Field label="Describe it" value={alt} onChangeText={setAlt} multiline maxLength={1000} />
      <View style={styles.actions}>
        <Button label="Cancel" kind="plain" onPress={onClose} />
        <Button
          label="Save"
          kind="primary"
          disabled={!alt.trim()}
          onPress={async () => {
            await save(image.id, { title: title.trim() || null, alt: alt.trim() });
            onClose();
          }}
        />
      </View>
    </Dialog>
  );
}

// Chapter headings sit above the chapter's text. Replacing one deletes the old file.
export function HeadingImage({ sectionId }: { sectionId: string }) {
  const { images, deleteImage } = useWorkspace();
  const heading = images.find((i) => i.kind === 'heading' && i.section_id === sectionId) ?? null;
  const [viewing, setViewing] = useState(false);
  const [editing, setEditing] = useState(false);
  const add = useAddImage('heading', sectionId);

  if (!heading)
    return (
      <View style={styles.headingEmpty}>
        <Pressable accessibilityRole="button" onPress={add.start} style={({ pressed }) => [styles.addLink, pressed && { opacity: 0.7 }]}>
          <Text style={styles.addText}>+ Heading image</Text>
        </Pressable>
        {add.dialog}
      </View>
    );

  return (
    <View style={styles.heading}>
      <Pressable accessibilityRole="imagebutton" accessibilityLabel={`${heading.alt}. Open full size.`} onPress={() => setViewing(true)}>
        <Picture path={heading.path} alt={heading.alt} width={heading.width} height={heading.height} fit="cover" style={styles.headingImage} />
      </Pressable>
      <View style={styles.row}>
        {heading.title ? <Text style={styles.caption}>{heading.title}</Text> : <View style={{ flex: 1 }} />}
        <Button label="Details" kind="plain" onPress={() => setEditing(true)} />
        <Button label="Replace" kind="plain" onPress={add.start} />
        <Button label="Remove" kind="plain" onPress={() => deleteImage(heading.id)} />
      </View>
      <ImageViewer image={viewing ? heading : null} onClose={() => setViewing(false)} />
      <EditImageDialog image={editing ? heading : null} onClose={() => setEditing(false)} />
      {add.dialog}
    </View>
  );
}

// Dragging art from the library into the manuscript. The manuscript registers itself as the target;
// x and y are window coordinates.
export type ImageDropTarget = {
  hover: (x: number, y: number) => void;
  drop: (image: StoryImage) => void;
  cancel: () => void;
};
type DropCtx = {
  target: { current: ImageDropTarget | null };
  register: (t: ImageDropTarget) => () => void;
  setGhost: (g: { image: StoryImage; x: number; y: number } | null) => void;
};
const Drop = createContext<DropCtx | null>(null);
const GHOST = 120;

// Registers the manuscript as the drop target. Returns the unregister function, or null outside the provider.
export function useImageDropRegister() {
  return useContext(Drop)?.register ?? null;
}

export function ImageDropProvider({ children }: { children: ReactNode }) {
  const target = useRef<ImageDropTarget | null>(null);
  const box = useRef<ComponentRef<typeof View>>(null);
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const [ghost, setGhost] = useState<{ image: StoryImage; x: number; y: number } | null>(null);
  const [ctx] = useState<DropCtx>(() => ({
    target,
    setGhost,
    register: (t) => {
      target.current = t;
      return () => {
        if (target.current === t) target.current = null;
      };
    },
  }));
  return (
    <Drop.Provider value={ctx}>
      <View ref={box} style={{ flex: 1 }} onLayout={() => box.current?.measureInWindow((x, y) => setOrigin({ x, y }))}>
        {children}
        {ghost ? (
          <View pointerEvents="none" style={[styles.ghost, { left: ghost.x - origin.x - GHOST / 2, top: ghost.y - origin.y - GHOST / 3 }]}>
            <Picture path={ghost.image.path} alt="" width={ghost.image.width} height={ghost.image.height} />
          </View>
        ) : null}
      </View>
    </Drop.Provider>
  );
}

// A library thumbnail that can be dragged onto the manuscript, between two paragraphs.
function DraggableThumb({ image, onOpen }: { image: StoryImage; onOpen: () => void }) {
  const ctx = useContext(Drop);
  const active = useRef(false);
  const pan = usePanGesture({
    runOnJS: true,
    enabled: Boolean(ctx),
    minDistance: Platform.OS === 'web' ? 6 : undefined,
    activateAfterLongPress: Platform.OS === 'web' ? undefined : 220,
    onActivate: (e) => {
      active.current = true;
      if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      ctx?.setGhost({ image, x: e.absoluteX, y: e.absoluteY });
    },
    onUpdate: (e) => {
      if (!active.current) return;
      ctx?.setGhost({ image, x: e.absoluteX, y: e.absoluteY });
      ctx?.target.current?.hover(e.absoluteX, e.absoluteY);
    },
    onFinalize: (e) => {
      if (active.current) {
        if (!e.canceled) ctx?.target.current?.drop(image);
        else ctx?.target.current?.cancel();
      }
      active.current = false;
      ctx?.setGhost(null);
    },
  });
  return (
    <GestureDetector gesture={pan}>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={`${image.title ?? image.alt}. Open full size.`}
        onPress={onOpen}
        style={[styles.thumbWrap, Platform.OS === 'web' && ctx ? { cursor: 'grab' } : undefined]}>
        <Picture path={image.path} alt={image.alt} width={image.width} height={image.height} style={styles.thumb} />
      </Pressable>
    </GestureDetector>
  );
}

// Handlers the manuscript gives an image paragraph so it can be dragged between paragraphs.
export type ImageDrag = {
  onStart: (id: string) => void;
  onMove: (id: string, dy: number) => void;
  onEnd: (id: string) => void;
  // Keyboard and screen reader route: one paragraph up or down.
  onStep: (id: string, dir: -1 | 1) => void;
  canStep: (id: string, dir: -1 | 1) => boolean;
};

// An image paragraph in the manuscript. Drag it (mouse, or press and hold on a phone) to put it between two paragraphs.
export function InlineImage({ paragraphId, drag }: { paragraphId: string; drag?: ImageDrag }) {
  const { bySection, sections, images, deleteParagraph } = useWorkspace();
  const p = sections.flatMap((s) => bySection.get(s.id) ?? []).find((x) => x.id === paragraphId);
  const media = p?.media;
  const [viewing, setViewing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [lifted, setLifted] = useState(false);
  const active = useRef(false);
  const dy = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: dy.value }] }));

  const pan = usePanGesture({
    runOnJS: true,
    enabled: Boolean(drag),
    minDistance: Platform.OS === 'web' ? 6 : undefined,
    activateAfterLongPress: Platform.OS === 'web' ? undefined : 220,
    onActivate: () => {
      active.current = true;
      setLifted(true);
      if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      drag?.onStart(paragraphId);
    },
    onUpdate: (e) => {
      dy.set(e.translationY);
      drag?.onMove(paragraphId, e.translationY);
    },
    onFinalize: () => {
      dy.set(withTiming(0, { duration: 120 }));
      if (active.current) drag?.onEnd(paragraphId);
      active.current = false;
      setLifted(false);
    },
  });

  if (!p || !media) return null;
  const source = media.image_id ? (images.find((i) => i.id === media.image_id) ?? null) : null;
  return (
    <Animated.View style={[styles.inline, lifted && styles.lifted, style]}>
      <GestureDetector gesture={pan}>
        <View style={drag && Platform.OS === 'web' ? { cursor: lifted ? 'grabbing' : 'grab' } : undefined}>
          <Pressable
            accessibilityRole="imagebutton"
            accessibilityLabel={`${media.alt}. Open full size.`}
            accessibilityActions={drag ? [...(drag.canStep(paragraphId, -1) ? [{ name: 'up', label: 'Move up' }] : []), ...(drag.canStep(paragraphId, 1) ? [{ name: 'down', label: 'Move down' }] : [])] : undefined}
            onAccessibilityAction={(e) => drag?.onStep(paragraphId, e.nativeEvent.actionName === 'up' ? -1 : 1)}
            onPress={() => setViewing(true)}>
            <Picture path={media.path} alt={media.alt} width={media.width} height={media.height} style={styles.inlineImage} />
          </Pressable>
          {drag ? (
            <View pointerEvents="none" style={styles.grip}>
              <Icon name={icons.drag} size={18} color={colors.paper} />
            </View>
          ) : null}
        </View>
      </GestureDetector>
      {media.caption ? <Text style={styles.caption}>{media.caption}</Text> : null}
      <View style={styles.row}>
        <View style={{ flex: 1 }} />
        {source ? <Button label="Details" kind="plain" onPress={() => setEditing(true)} /> : null}
        <Button label="Remove from chapter" kind="plain" onPress={() => deleteParagraph(p.id)} />
      </View>
      <ImageViewer image={viewing ? { ...media, title: media.caption } : null} onClose={() => setViewing(false)} />
      <EditImageDialog image={editing ? source : null} onClose={() => setEditing(false)} />
    </Animated.View>
  );
}

// The project's whole library: headings by chapter, references, and art.
export function ImagesPanel({ sectionId }: { sectionId: string | null }) {
  const { project, images, sections, bySection, deleteImage, placeImage } = useWorkspace();
  const [viewing, setViewing] = useState<StoryImage | null>(null);
  const [editing, setEditing] = useState<StoryImage | null>(null);
  const reference = useAddImage('reference', null);
  const art = useAddImage('art', null);
  const label = new Map(sections.map((s) => [s.id, s.label]));

  async function place(img: StoryImage) {
    if (!sectionId) return;
    // After the paragraph at the top of the screen, so it lands where the author is reading. Drag it from there.
    const list = bySection.get(sectionId) ?? [];
    const spot = project ? await loadSpot(project.id) : null;
    const here = spot?.section === sectionId ? list.find((p) => p.id === spot.para) : undefined;
    await placeImage(img, sectionId, (here ?? list.at(-1))?.id ?? null);
  }

  const group = (kind: ImageKind, title: string, add?: () => void, addLabel?: string) => {
    const list = images.filter((i) => i.kind === kind);
    return (
      <View style={styles.group}>
        <View style={styles.row}>
          <Text style={styles.groupTitle} accessibilityRole="header">
            {title}
          </Text>
          {add ? <Button label={addLabel ?? 'Add'} kind="secondary" onPress={add} /> : null}
        </View>
        {list.length ? (
          list.map((img) => (
            <View key={img.id} style={styles.item}>
              {kind === 'art' && sectionId ? (
                <DraggableThumb image={img} onOpen={() => setViewing(img)} />
              ) : (
                <Pressable accessibilityRole="imagebutton" accessibilityLabel={`${img.title ?? img.alt}. Open full size.`} onPress={() => setViewing(img)} style={styles.thumbWrap}>
                  <Picture path={img.path} alt={img.alt} width={img.width} height={img.height} style={styles.thumb} />
                </Pressable>
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.itemTitle} numberOfLines={2}>
                  {img.title ?? img.alt}
                </Text>
                {kind === 'heading' && img.section_id ? <Text style={styles.itemMeta}>{label.get(img.section_id)}</Text> : null}
                {img.source === 'mcp' ? <Text style={styles.itemMeta}>From your AI</Text> : null}
                <View style={styles.itemActions}>
                  {kind === 'art' && sectionId ? <Button label="Place in chapter" kind="plain" onPress={() => place(img)} /> : null}
                  <Button label="Details" kind="plain" onPress={() => setEditing(img)} />
                  <Button label="Delete" kind="plain" onPress={() => deleteImage(img.id)} />
                </View>
              </View>
            </View>
          ))
        ) : (
          <Text style={styles.none}>None yet.</Text>
        )}
      </View>
    );
  };

  return (
    <ScrollView contentContainerStyle={styles.panel}>
      {group('reference', 'Reference images', reference.start, 'Add reference')}
      {group('art', 'Art', art.start, 'Add art')}
      {group('heading', 'Chapter headings')}
      <ImageViewer image={viewing} onClose={() => setViewing(null)} />
      <EditImageDialog image={editing} onClose={() => setEditing(null)} />
      {reference.dialog}
      {art.dialog}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  frame: { width: '100%', backgroundColor: colors.sunk, overflow: 'hidden', borderRadius: radius.control },
  preview: { width: '100%', height: 160, borderRadius: radius.control, backgroundColor: colors.sunk },
  problem: { fontFamily: fonts.sans, fontSize: 14, color: colors.deleteFg },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  caption: { flex: 1, fontFamily: fonts.serif, fontSize: 14, fontStyle: 'italic', color: colors.ink2 },
  heading: { marginLeft: 48, marginBottom: space.lg, gap: space.xs },
  headingImage: { aspectRatio: undefined, height: 200 },
  headingEmpty: { marginLeft: 48, marginBottom: space.sm },
  addLink: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingRight: space.md },
  addText: { fontFamily: fonts.sansMedium, fontSize: 15, color: colors.accent },
  inline: { flex: 1, paddingVertical: space.sm, gap: space.xs },
  inlineImage: { maxHeight: 480 },
  lifted: { opacity: 0.92, boxShadow: '0 8px 24px rgba(30, 26, 21, 0.28)', borderRadius: radius.control, backgroundColor: colors.surface },
  grip: { position: 'absolute', top: space.sm, left: space.sm, width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(30, 26, 21, 0.7)', alignItems: 'center', justifyContent: 'center' },
  viewer: { flex: 1, backgroundColor: colors.ink },
  viewerBar: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.lg, paddingRight: space.sm },
  viewerTitle: { flex: 1, fontFamily: fonts.serifBold, fontSize: 18, color: colors.paper },
  viewerAlt: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: colors.paper, padding: space.lg },
  panel: { padding: space.lg, gap: space.xl },
  group: { gap: space.md },
  groupTitle: { flex: 1, fontFamily: fonts.serifBold, fontSize: 18, color: colors.ink },
  item: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  thumbWrap: { width: 96 },
  thumb: { borderRadius: radius.control },
  ghost: { position: 'absolute', width: GHOST, opacity: 0.85, borderRadius: radius.control, overflow: 'hidden', boxShadow: '0 8px 24px rgba(30, 26, 21, 0.28)' },
  itemTitle: { fontFamily: fonts.sansMedium, fontSize: 15, color: colors.ink },
  itemMeta: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted },
  itemActions: { flexDirection: 'row', flexWrap: 'wrap', marginLeft: -space.md },
  none: { fontFamily: fonts.sans, fontSize: 14, color: colors.muted },
});
