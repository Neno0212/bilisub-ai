import { describe, expect, it } from 'vitest';
import { buildYtDlpCommand } from '../src/shared/ytdlp';

describe('yt-dlp command builder', () => {
  const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

  it('generates best MP4 merge command without cookies', () => {
    const cmd = buildYtDlpCommand(url, 'best_mp4', false);
    expect(cmd).toContain('--merge-output-format mp4');
    expect(cmd).not.toContain('--cookies-from-browser');
    expect(cmd).toContain(`"${url}"`);
  });

  it('generates 1080p command with chrome cookies when enabled', () => {
    const cmd = buildYtDlpCommand(url, '1080p_mp4', true);
    expect(cmd).toContain('--cookies-from-browser chrome');
    expect(cmd).toContain('height<=1080');
  });

  it('generates MP3 audio extraction command', () => {
    const cmd = buildYtDlpCommand(url, 'audio_mp3', false);
    expect(cmd).toContain('--audio-format mp3');
  });
});
