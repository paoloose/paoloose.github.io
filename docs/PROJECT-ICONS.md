# Crayon icons for featured projects

<img src="../public/projects/mico.png" width="68" alt="Mico wearing headphones at a turntable"> <img src="../public/projects/nur.png" width="68" alt="Nur firefly"> <img src="../public/projects/docky.png" width="68" alt="Docky snail"> <img src="../public/projects/local-share.png" width="68" alt="Local Share carrier pigeon">

Aim for the softness of **Mico** on the left. At homepage size you should see a few pencil strokes across the headphones and still be able to trace their outline easily. The firefly, snail and pigeon show how to simplify a subject into a few large shapes.

## Choose the references

1. Inspect the project's actual app icon, logo or mascot first. Use its colors and keep the features that make it recognizable. For Mico those are the cream face, closed eyes, deep plum headphones and turntable. The app icon gives a better color match than the website's bright lavender accent.
2. If the project has no artwork, choose one visual metaphor for what it does. Pick two or three colors from the set, such as sky blue, mustard, terracotta or leaf green (`#7bc96f`, `#239a3b`), with a dark graphite outline.
3. Use the image generation tool. Attach the project's artwork first when available, followed by [Mico](../public/projects/mico.png) and one other icon from the row above. Generate one transparent square PNG per project. Leave existing icons alone unless revising one of them.

## Reusable prompt

Fill in the brackets. Omit the first-reference instruction when there is no original artwork.

> Draw one small project icon of [subject and pose]. Use the first reference for the silhouette, identifying features and colors. Preserve [two or three defining features] in [palette]. Use the other references only for drawing style, matching Mico's level of texture.
>
> Draw it like a talented kid using wax crayons and colored pencils on paper. Warm, playful and simple enough to recognize at 48 px. Use a few big shapes, gently uneven dark outlines and soft, visible strokes that follow each shape. Keep the color mostly filled in, roughly 90% pigment with 10% lighter streaks. Let a little grain show through. Avoid broad white gaps, heavy scribbling, perfectly flat vector fills and glossy shading.
>
> Center the whole subject on a transparent square. Let its longest dimension fill about 92–95% of the canvas with a narrow clear margin. Keep the paper texture inside the drawing. No text, letters, numbers, labels, frame, app tile, ground shadow, scenery or extra decorations.

## Export and review

Save the generated original outside the repo. For example, with ImageMagick, replace the input path and slug below and run from the repository root.

```sh
slug=my-project
convert /path/to/generated.png -resize 160x160 -background none -gravity center \
  -extent 160x160 "public/projects/$slug.png"
```

- Use a **160 × 160 transparent PNG** in [public/projects](../public/projects/). For a new featured project, add the repository ID to `pinned` and set its override to `icon: 'my-project'` without the extension in [Projects.astro](../src/components/Projects.astro).
- Run `npm run dev` and compare the icon with its neighbors on the homepage in both themes. [ProjectList.astro](../src/components/ProjectList.astro) displays it at 4rem (normally 68 px) and slightly dims it in dark mode. Check the silhouette at 48 px too.
- If it looks flat, ask for a few broader, lighter strokes within the colored shapes. If it looks scratchy, fill the white gaps and simplify the outline. Keep the palette, pose and identifying features fixed. Judge the result at display size before replacing the file.
