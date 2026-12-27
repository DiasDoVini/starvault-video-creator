# Contributing

## Send a scene to the gallery

1. In the editor, select some clips and choose **Save as my scene**. Give it a clear name, write who made it, and turn on what people should fill in.
2. Open it in **Scenes** or on the home page, choose **Share**, then **Save the file and open the form**.
3. Attach the `.starscene.gz` file to the form and post it. The form is public.

No GitHub account? Choose **No GitHub account? Save it and post it on Discord** instead, and post the file in the [STARVAULT Discord](https://discord.com/invite/starvaultvr) with the words "for the Video Creator gallery". It is public there too.

Good scenes are easy to reuse: short words, few layers, and places for footage instead of your own videos. Use media from the kit or pictures you made. A scene in the gallery can have 2 MB. No ads, insults or other people's logos.

Someone looks at every scene, and may say no or ask for changes.

## Add a scene that was sent (for maintainers)

Download the file into an empty folder, then:

```
node scripts/gallery-add.mjs path/to/scene.starscene.gz --check
npm run dev
node scripts/gallery-add.mjs path/to/scene.starscene.gz --id short-name
```

`--check` validates the file and prints every text in it. The second run needs the dev server, draws the preview and writes three things in `public/gallery`: the scene, its picture and its line in `index.json`. Look at the picture, open the scene, run `npm test`, and commit if you want it in the gallery. To take a scene out, delete its two files and its line.

## Code

`npm install`, `npm run dev`, and `npm test` before a pull request. Every text of the interface goes through `tr(english, portuguese)`.
