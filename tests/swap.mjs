// The same small cut as Final Cut Pro, Final Cut Pro 7 (Premiere, Resolve), OpenTimelineIO and an edit list pass it on.
// 1920x1080, 25 pictures a second: two seconds of film from second 1, half as large and up on the right; then one second of it from second 4.
export const fcpxml = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE fcpxml>
<fcpxml version="1.11"><resources>
<format id="r1" frameDuration="100/2500s" width="1920" height="1080"/>
<asset id="r2" name="film" start="3600s" duration="6s" hasVideo="1" hasAudio="1" format="r1"><media-rep kind="original-media" src="file:///Volumes/My%20Disk/film.mov"/></asset>
<effect id="r3" name="Basic Title" uid=".../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti"/>
<effect id="r4" name="Cross Dissolve" uid="x"/><effect id="r5" name="Gaussian Blur" uid="FFGaussianBlur"/>
</resources><library><event name="E"><project name="Swap"><sequence format="r1" duration="3s"><spine>
<asset-clip ref="r2" offset="0s" name="film" start="3601s" duration="2s">
<adjust-transform position="50 25" scale="0.5 0.5" rotation="10"/><adjust-blend amount="0.5" mode="10 (Screen)"/><adjust-volume amount="-6dB"/>
<title ref="r3" lane="1" offset="3602s" start="3600s" duration="1s" name="T"><param name="Position" key="1" value="0 -100"/><text><text-style ref="ts1">Hello</text-style></text><text-style-def id="ts1"><text-style font="Open Sans" fontSize="54" fontColor="1 0 0 1" alignment="center"/></text-style-def></title>
<marker start="3602s" duration="1/25s" value="look"/><filter-video ref="r5" name="Gaussian Blur"><param name="Amount" key="1" value="20"/></filter-video></asset-clip>
<asset-clip ref="r2" offset="2s" name="film" start="3604s" duration="1s"><timeMap><timept time="3604s" value="3602s" interp="linear"/><timept time="3605s" value="3604s" interp="linear"/></timeMap></asset-clip>
</spine></sequence></project></event></library></fcpxml>`
const file = `<file id="f1"><name>film.mov</name><pathurl>file://localhost/Volumes/My%20Disk/film.mov</pathurl><rate><timebase>25</timebase><ntsc>FALSE</ntsc></rate><duration>150</duration><media><video><samplecharacteristics><width>1920</width><height>1080</height></samplecharacteristics></video><audio><channelcount>2</channelcount></audio></media></file>`
const number = (id, value) => `<parameter><parameterid>${id}</parameterid><name>${id}</name><value>${value}</value></parameter>`
export const xmeml = `<?xml version="1.0"?><!DOCTYPE xmeml><xmeml version="5"><sequence id="s"><name>Swap</name><duration>75</duration><rate><timebase>25</timebase><ntsc>FALSE</ntsc></rate>
<media><video><format><samplecharacteristics><width>1920</width><height>1080</height></samplecharacteristics></format><track>
<clipitem id="c1"><name>film</name><rate><timebase>25</timebase><ntsc>FALSE</ntsc></rate><start>0</start><end>50</end><in>25</in><out>75</out>${file}
<filter><effect><name>Basic Motion</name><effectid>basic</effectid>${number('scale', 50)}${number('rotation', -10)}${number('center', '<horiz>0.28125</horiz><vert>-0.25</vert>')}</effect></filter><filter><effect><name>Opacity</name><effectid>opacity</effectid>${number('opacity', 50)}</effect></filter><compositemode>screen</compositemode></clipitem>
<clipitem id="c2"><name>film</name><rate><timebase>25</timebase><ntsc>FALSE</ntsc></rate><start>50</start><end>75</end><in>25</in><out>50</out><file id="f1"/><filter><effect><name>Time Remap</name><effectid>timeremap</effectid>${number('speed', 200)}</effect></filter></clipitem>
</track></video><audio><track><clipitem id="a1"><name>film</name><rate><timebase>25</timebase><ntsc>FALSE</ntsc></rate><start>0</start><end>50</end><in>25</in><out>75</out><file id="f1"/></clipitem></track><track><clipitem id="a2"><name>film</name><rate><timebase>25</timebase><ntsc>FALSE</ntsc></rate><start>0</start><end>50</end><in>25</in><out>75</out><file id="f1"/></clipitem></track></audio></media>
<marker><name>look</name><in>25</in><out>-1</out></marker></sequence></xmeml>`
const span = (at, long) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: { OTIO_SCHEMA: 'RationalTime.1', rate: 25, value: at }, duration: { OTIO_SCHEMA: 'RationalTime.1', rate: 25, value: long } })
const source = { OTIO_SCHEMA: 'ExternalReference.1', target_url: '/Volumes/My Disk/film.mov', available_range: span(90000, 150) }
export const otio = JSON.stringify({ OTIO_SCHEMA: 'Timeline.1', name: 'Swap', tracks: { OTIO_SCHEMA: 'Stack.1', children: [{ OTIO_SCHEMA: 'Track.1', kind: 'Video', children: [
  { OTIO_SCHEMA: 'Clip.1', name: 'film', source_range: span(90025, 50), media_reference: source, markers: [{ OTIO_SCHEMA: 'Marker.2', name: 'look', marked_range: span(90050, 1) }], metadata: { cdl: { asc_sat: 0.5, asc_sop: { slope: [1, 1, 1], offset: [0, 0, 0], power: [1, 1, 1] } } } },
  { OTIO_SCHEMA: 'Gap.1', source_range: span(0, 25) },
  { OTIO_SCHEMA: 'Clip.1', name: 'film', source_range: span(90050, 25), media_reference: source, effects: [{ OTIO_SCHEMA: 'LinearTimeWarp.1', time_scalar: 2 }] },
] }] } })
export const edl = `TITLE: Swap
FCM: NON-DROP FRAME

001  FILM     V     C        10:00:01:00 10:00:03:00 01:00:00:00 01:00:02:00
* FROM CLIP NAME: film.mov
* ASC_SOP (1.2 1.2 1.2)(0 0 0)(1 1 1)
002  FILM     V     C        10:00:03:00 10:00:03:00 01:00:02:00 01:00:02:00
002  FILM     V     D    010 10:00:04:00 10:00:05:00 01:00:02:00 01:00:03:00
* FROM CLIP NAME: film.mov
* TO CLIP NAME: film.mov
M2   FILM       024.0                10:00:04:00
`
