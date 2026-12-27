import { canEncodeAudio, type AudioCodec } from 'mediabunny'

/**
 * The sound format for a file. MP4 needs AAC to play on phones, TVs and in QuickTime. Chrome on Linux
 * and Firefox cannot write it themselves, so an encoder that comes with monoCut takes over there.
 */
export async function soundCodec(mp4: boolean, options: { numberOfChannels: number; sampleRate: number; bitrate: number }): Promise<AudioCodec | undefined> {
  if (mp4) {
    if (await canEncodeAudio('aac', options)) return 'aac'
    try {
      const { registerAacEncoder } = await import('@mediabunny/aac-encoder')
      registerAacEncoder()
      if (await canEncodeAudio('aac', options)) return 'aac'
    } catch {
      // Opus still plays in browsers and most players.
    }
  }
  return (await canEncodeAudio('opus', options)) ? 'opus' : undefined
}
