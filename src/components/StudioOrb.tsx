import orb from '../assets/voice.jpg'

// Keep this surface independent of the transcript, even during pauses.
export function StudioOrb({ paused, level = 0, label }: {
  paused: boolean
  level?: number
  label: string
}) {
  return (
    <div className={paused ? 'orb paused' : 'orb'}>
      <div className="studio-label">{label}</div>
      <div style={{ transform: `scale(${paused ? 1 : 1 + Math.min(level * 0.8, 0.12)})` }}>
        <img src={orb} alt="" width="760" height="760" />
      </div>
    </div>
  )
}
