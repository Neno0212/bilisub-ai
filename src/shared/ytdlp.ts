export type YtDlpPreset = 'best_mp4' | '1080p_mp4' | 'audio_mp3';

export function buildYtDlpCommand(
  videoUrl: string,
  preset: YtDlpPreset,
  useChromeCookies = false,
): string {
  const safeUrl = videoUrl.replace(/"/g, '\\"');
  const cookieFlag = useChromeCookies ? ' --cookies-from-browser chrome' : '';

  switch (preset) {
    case 'best_mp4':
      return `yt-dlp${cookieFlag} -f "bv*+ba/b" --merge-output-format mp4 -o "%(title)s [%(id)s].%(ext)s" "${safeUrl}"`;
    case '1080p_mp4':
      return `yt-dlp${cookieFlag} -f "bv*[height<=1080]+ba/b[height<=1080]" --merge-output-format mp4 -o "%(title)s [1080p].%(ext)s" "${safeUrl}"`;
    case 'audio_mp3':
      return `yt-dlp${cookieFlag} -x --audio-format mp3 --audio-quality 0 -o "%(title)s [audio].%(ext)s" "${safeUrl}"`;
  }
}
