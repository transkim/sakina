# 99 Names recitation (app/audio/names/names.mp3)

Source: a 2:20 video the developer added (`Names_of_Allah.mp4`), which shows each name on screen while it is recited. It recites "Allah" first, then the names in the Tirmidhi order, without Al-Ahad (67).

How the track and timings were made:

1. Audio: `ffmpeg -i Names_of_Allah.mp4 -vn -ac 1 -ar 44100 -c:a libmp3lame -b:a 64k -map_metadata -1 names.mp3`
2. Name changes: the name area of the video (crop 400x90 at 88,770) was compared frame by frame; 98 changes give 99 on-screen names, each checked by eye against its number (n / 99).
3. Pauses: `silencedetect=noise=-35dB:d=0.25` on the audio. Every on-screen name lines up with one spoken segment (Al-Haqq has a short pause inside it).
4. Each name's clip is its spoken segment, 0.06 s before to 0.12 s after. Results are the `t` values in `app/js/names-data.js`.
