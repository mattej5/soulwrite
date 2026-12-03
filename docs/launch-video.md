# SoulWrite launch video

Target: 90 seconds, 16:9, 1080p. Shown in class 2026-12-03, followed by a live demo on the iPhone.
Tone: YC launch video. Fast cuts, big type, one idea per beat, music drops on the product reveal.

## Demo story

**"The Last Inventory of Gull Rock Light"**. A lighthouse keeper on the night before the light is automated counts every object in the tower, and each object pulls up a memory. Three short chapters:

1. *Brass* (the lens, the logbook, the kettle)
2. *Salt* (her late husband's oilskin, a bottle of ink gone to sludge)
3. *Dark* (the last lighting, and the one thing she refuses to count)

Why this story: each object is a natural bible card (Character: Maren Tull; Place: Gull Rock; Object: the oilskin; Thread: "what's in the locked drawer"), and the ending turns on a planted thread, which shows continuity.

Images from Gemini web chat: a cover (lighthouse at dusk, painterly), and one header per chapter. Same style prompt for all four so they match.

## Post demo

Channel: "LinkedIn". The post starts empty. Chat interviews the author one question at a time, each with 3 or 4 answers to tap (chat function `answer_options`), then drafts the post as a proposal. After Keep, the hook beat offers three hooks to tap. Expected post: "I built a writing app that refuses to rewrite your whole story." 

## Beats

| # | Time | Screen | VO (you) | On-screen type |
|---|---|---|---|---|
| 1-2 | 0:00-0:04 | Gemini, ¶ pasted in with the request. | "Every AI writer has the same problem." | **Every AI writer has the same problem.** |
| 3 | 0:04-0:14 | Gemini's real reply: ¶3 rewritten at twice the length, invented details, an em dash, nothing tracked. | "You ask it to fix one paragraph. It doubles it, makes things up, and leaves you to paste it back in." | **You asked for one paragraph.** |
| 4 | 0:20-0:24 | Hard cut to black. Music drops. Wordmark writes itself in. | "So we built SoulWrite." | Wordmark |
| 5 | 0:24-0:36 | SoulWrite, Gull Rock project. Tap ¶7. Type "make her angrier." Proposal card shows only ¶7 with tracked changes. Swipe to keep. | "Pick the paragraph. Say what's wrong. Only that paragraph changes." | **One paragraph. Tracked changes. Your call.** |
| 6 | 0:36-0:46 | Open the story bible. Scroll cards with Gemini images. Lock "Maren never cries in front of anyone" as Your angle. | "It remembers your characters, your world and your rules. Every chapter, every time." | **It remembers.** |
| 7 | 0:46-0:54 | Chat: "Does chapter 3 contradict anything?" Continuity note jumps to ¶22. | "And it tells you when you contradict yourself." | **Continuity, built in.** |
| 8 | 0:54-1:06 | The flame next to the title is empty (0%: every paragraph is AI, kept as it was). Rewrite ¶7 by hand, add two cards of your own. The flame fills from the base and flickers. Open it: the big flame and the counts. | "And this is the part I care about. This flame is how much of this story is yours. Not the AI's. Yours." | **Prove it's yours.** |
| 9 | 1:06-1:18 | LinkedIn channel, New post. Type "post about launching SoulWrite." The agent asks one question with four answers to tap. Tap one. It pushes for a specific, with four more. Tap one. It drafts the post as a proposal. Keep. Hook options appear; tap one. | "Posts work the same way. It doesn't write for you. It interviews you, one tap at a time, until the post has something only you could say." | **It asks. You answer. It's yours.** |
| 10 | 1:18-1:24 | Split screen, laptop left, iPhone right. Keep a proposal on the laptop. The phone shows it within a second, ochre wash and all, and its flame fills at the same moment. | "Write on your laptop. Pick it up on your phone. It's already there." | **Everywhere you write.** |
| 10b | after 10 | Your agent proposes ¶6 over MCP; the phone shows it, Keep. | "Already have an AI you like? Bring it. Claude, or any agent that connects over MCP, works right in your story. Its edits still wait for you to keep them." | **Bring your own AI.** |
| 11 | 1:24-1:30 | Wordmark, URL. Music out. | "SoulWrite. Keep your soul in the writing." | **soulwrite-three.vercel.app** |

Recorded takes showed Gemini remembering the story in a new chat, so the "It forgot" beat was cut. Beat 3 must show what Gemini actually does. If a take keeps the rest of the story intact, run it again with a fresh chat; if it never drifts, the line changes to match what it did. No faked screens.

## Production

- **Story content**: written by Claude into a real SoulWrite project through the SoulWrite MCP tools (create_project, add_section, propose_insert), then kept, so beat 8 starts with mostly-AI text and a low soul meter.
- **Images**: Gemini web chat in your Chrome, downloaded to `assets/demo/` (you approve each download).
- **Screen capture**: Mac web app with `screencapture -v` at 1920x1080 browser size. iPhone footage from the iOS Simulator with `xcrun simctl io booted recordVideo`, framed in a device mockup.
- **Title cards**: HTML/CSS animations rendered to video with Playwright, so type and motion match the app's fonts (Literata, Inter, Homemade Apple wordmark).
- **Edit**: ffmpeg (needs `brew install ffmpeg`) assembles cuts, cards, VO and music from an edit list in this folder. Re-renders in about a minute, so changes to timing are cheap.
- **VO**: you record the 11 lines above as separate takes (phone voice memo is fine, quiet room). I cut them to the beats.
- **Music**: one 90-second royalty-free track, about 120 BPM, with a clear drop near 0:20. Options below.

## Music

Default: a track from the YouTube Audio Library or Pixabay Music (free, no attribution needed on most tracks; check the track's license line). Search "cinematic tech build up" or "upbeat electronic launch". You pick and download it, I align the drop to beat 4.

## Live demo checklist (after the video)

1. iPhone signed in, Gull Rock project open on chapter 2.
2. Wi-Fi checked in the room; hotspot as backup.
3. Show: tap a paragraph, ask for a change, keep it. Then refresh to show the resume.

## Edit (built 2026-12-02)

- `video/edit.py` holds the edit list and renders `video/out/soulwrite-launch.mp4` (about 95s). `--stills` renders one frame per segment for a quick look.
- Voiceover: open `video/vo/recorder.html`, choose the `video/vo` folder, record each line. Each take saves as `vo-NN`. Rerun `edit.py`: every segment holds its last frame until its line ends.
- Music: drop one track in `video/music/`. It plays under the VO and ducks while you talk.
