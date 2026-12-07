import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

const exec = promisify(execFile);
const windows = process.platform === 'win32';
const ffmpeg = process.env.KAAMSETU_FFMPEG || 'ffmpeg';
const ffprobe = process.env.KAAMSETU_FFPROBE || 'ffprobe';
const voiceScript = fileURLToPath(new URL('./voice.ps1', import.meta.url));
const latinFont = windows ? 'C:/Windows/Fonts/arial.ttf' : '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const hindiFont = windows ? 'C:/Windows/Fonts/Nirmala.ttc' : '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf';

async function execute(command, args, cwd) {
  try {
    return await exec(command, args, { cwd, timeout: 60000, windowsHide: true });
  } catch {
    throw new Error('Could not run ' + (command === ffmpeg ? 'FFmpeg' : command === ffprobe ? 'ffprobe' : 'speech synthesis') +
      '. Check executable paths, fonts and the selected voice.');
  }
}

function stamp(seconds) {
  return new Date(Math.round(seconds * 1000)).toISOString().slice(11,23).replace('.',',');
}

function wrap(value, width) {
  const lines = [''];
  for (const word of value.split(/\s+/)) {
    if (word.length > width) throw new Error('A word is too long for the video frame.');
    const index = lines.length - 1;
    if (lines[index] && lines[index].length + word.length + 1 > width) lines.push(word);
    else lines[index] = (lines[index] + ' ' + word).trim();
  }
  return lines.join('\n');
}

export async function renderVideo(input, target) {
  await mkdir(target, { recursive: true });
  await copyFile(process.env.KAAMSETU_VIDEO_FONT || (input.language === 'hi' ? hindiFont : latinFont),join(target,'font.ttf'));
  await copyFile(latinFont,join(target,'brand.ttf'));
  await writeFile(join(target,'title.txt'),wrap(input.title, 27));
  const playlist = [];
  const subtitles = [];
  let elapsed = 0;
  const tts = process.env.KAAMSETU_ESPEAK;
  const wasm = process.env.KAAMSETU_ESPEAK_WASM;
  const voice = input.language === 'hi' ? 'hi' : input.language === 'hinglish' ? 'en-in' : 'en';
  for (const [index,line] of input.lines.entries()) {
    const text = 'speech-' + index + '.txt';
    const card = 'card-' + index + '.txt';
    const audio = 'speech-' + index + '.wav';
    const scene = 'scene-' + index + '.mp4';
    await writeFile(join(target,text),line);
    await writeFile(join(target,card),wrap(line,26));
    if (wasm && input.language === 'hi') {
      const { default: makeSpeech } = await import(pathToFileURL(wasm).href);
      const engine = await makeSpeech({noExitRuntime:true,
        arguments:['-b','1','-v',voice,'-s','145','-w','/draft.wav',line]});
      await writeFile(join(target,audio),engine.FS.readFile('/draft.wav'));
    } else if (tts || !windows) {
      await execute(tts || 'espeak-ng',['-v',voice,'-s','145','-f',text,'-w',audio],target);
    } else {
      await execute('powershell.exe',['-NoProfile','-NonInteractive','-File',voiceScript,join(target,text),join(target,audio),voice],target);
    }
    const measure = await execute(ffprobe,['-v','error','-show_entries','format=duration','-of','csv=p=0',audio],target);
    const spoken = Number(measure.stdout.trim());
    if (!Number.isFinite(spoken) || spoken <= 0 || spoken > 25) throw new Error('Voice clip has an invalid duration.');
    const length = Math.max(2.5,Math.ceil((spoken + 0.4) * 30) / 30);
    const filters = [
      'drawbox=x=78:y=190:w=924:h=1540:color=0x123f43:t=fill',
      'drawbox=x=78:y=190:w=924:h=10:color=0xf4bb70:t=fill',
      'drawtext=fontfile=brand.ttf:text=KaamSetu:fontcolor=0xf4bb70:fontsize=55:x=(w-tw)/2:y=265',
      'drawtext=fontfile=font.ttf:textfile=title.txt:expansion=none:fontcolor=white:fontsize=54:line_spacing=15:x=(w-tw)/2:y=440',
      'drawtext=fontfile=font.ttf:textfile=' + card + ':expansion=none:fontcolor=white:fontsize=60:line_spacing=24:x=(w-tw)/2:y=(h-th)/2',
      'drawtext=fontfile=brand.ttf:text=getkaamsetu.in:fontcolor=0xf4bb70:fontsize=39:x=(w-tw)/2:y=1555',
    ];
    await execute(ffmpeg,['-loglevel','error','-y','-filter_threads','1','-f','lavfi','-i','color=c=0x08272d:s=1080x1920:r=30',
      '-i',audio,'-vf',filters.join(','),'-af','apad','-t',String(length),'-c:v','libx264','-preset','ultrafast',
      '-threads','2','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','1',scene],target);
    playlist.push("file '" + scene + "'");
    subtitles.push((index+1) + '\n' + stamp(elapsed) + ' --> ' + stamp(elapsed+length) + '\n' + line);
    elapsed += length;
  }
  await writeFile(join(target,'scenes.txt'),playlist.join('\n') + '\n');
  await execute(ffmpeg,['-loglevel','error','-y','-f','concat','-safe','1','-i','scenes.txt','-c','copy','-movflags','+faststart','video.mp4'],target);
  await execute(ffmpeg,['-loglevel','error','-y','-i','video.mp4','-frames:v','1','thumbnail.jpg'],target);
  await writeFile(join(target,'subtitles.srt'),subtitles.join('\n\n') + '\n');
  await writeFile(join(target,'caption.txt'),input.title + '\n\n' + input.lines.join(' ') + '\n\nhttps://www.getkaamsetu.in\n#KaamSetu #Hiring #CareerTips\n');
  const probe = await execute(ffprobe,['-v','error','-show_streams','-show_format','-of','json','video.mp4'],target);
  const { streams, format } = JSON.parse(probe.stdout);
  if (!streams.some(stream => stream.width === 1080 && stream.height === 1920 && stream.codec_name === 'h264') ||
      !streams.some(stream => stream.codec_type === 'audio') || Number(format.duration) > 180) {
    throw new Error('Export failed video dimensions, audio or duration checks.');
  }
  const fingerprint = createHash('sha256').update(await readFile(join(target,'video.mp4')))
    .update(await readFile(join(target,'caption.txt'))).digest('hex');
  return { title:input.title, language:input.language, due:input.due, duration:Number(format.duration), resolution:'1080 × 1920', fingerprint,
    visuals:'Original KaamSetu typography and geometric cards', review:'Review the spoken audio, subtitles and factual claims before publication.' };
}
