# OD ADS 9-second video prompt and storyboard

The requested MP4 cannot be rendered directly in this chat. This generator-ready prompt uses the selected alternative: a prompt and storyboard.

## Reference images

Upload these images to the video generator as visual references:

| Role | Reference |
|---|---|
| Auto-rickshaw | [OD ADS vehicle photo](./assets/od-ads-vehicle.png) |
| Bike / ad-cycle | [Side-profile bike reference](./assets/bike-reference-profile.png) |
| Bike context only | [Street reference 1](./assets/bike-reference-street-1.png), [street reference 2](./assets/bike-reference-street-2.png) |
| Share auto | [Mobile vehicle campaign photo](./assets/mobile-vehicle-campaign.jpg) |
| Roadside hoardings | [Roadside billboard photo](./assets/roadside-billboards.jpg) |

Use the isolated side-profile bike image as the bike's design reference. The other bike screenshots are context only; do not combine their different cycle models. Crop out screenshot borders, interface icons, and unrelated example-ad artwork when preparing references.

## Main prompt

Create a realistic, bright daytime, 9-second, seamless-looping 16:9 video in 1920x1080 at 30 fps (270 frames). Show a clean Indian small-city street: paved road with clear lane markings, modest local shops, trees, utility poles, and roadside advertising hoardings visible on both sides. Use natural daylight, believable road perspective, and gentle background parallax.

Animate the exact uploaded OD ADS auto-rickshaw, ad-bicycle, and share-auto reference vehicles. Preserve each reference vehicle's real silhouette, frame, body, wheels, lights, proportions, colors, and attachments. Do not redesign, redraw, morph, or blend their mechanical parts. Show each vehicle in a readable side-tracking view, traveling steadily left-to-right in the same lane, at the same scale and road position through the changes. Keep the vehicle fully recognizable and its wheels on the road. Road markings, trees, shops, and hoardings move smoothly right-to-left to convey forward travel; no camera shake, sudden speed changes, or jump cuts.

Timing:

- 0.00-2.75 seconds: OD ADS auto-rickshaw.
- 2.75-3.25 seconds: a clean, quick 0.5-second horizontal slide/wipe swaps only the vehicle to the referenced ad-bicycle. The change is centered at 3.00 seconds.
- 3.25-5.75 seconds: ad-bicycle.
- 5.75-6.25 seconds: the same 0.5-second slide/wipe swaps only the vehicle to the referenced share auto. The change is centered at 6.00 seconds.
- 6.25-8.50 seconds: share auto.
- 8.50-9.00 seconds: the same slide/wipe returns to the original auto-rickshaw, completing the loop at 9.00 seconds.

Keep the vehicle on one continuous path and at the same screen position, orientation, and apparent speed during every transition. Use a crisp occlusion/wipe, not a melting morph. The last moment must flow into the opening auto-rickshaw frame: match the vehicle pose, road-marking phase, camera position, daylight, and background cycle so the loop has no visible jump, fade, or black frame.

Brand every visible vehicle side panel and both roadside hoarding faces with the exact words **OD ADS**, in bold condensed sans-serif lettering, brand yellow **#F3C400** on a dark charcoal panel. Keep both hoardings visible and branded at the same time. Brand text must remain sharp, stable, correctly spelled, and perspective-tracked to its surface in every frame.

Only the words “OD ADS” may be readable. Do not add any other text, captions, numbers, symbols, logos, or watermark. No close-up people or faces; ideally show no pedestrians. Keep shopfront signs blank or unreadable.

### Text-fidelity finishing

If the video model cannot render “OD ADS” cleanly, generate the same animation with blank, flat vehicle panels and blank hoarding faces. Then add “OD ADS” as a separate, sharp 2D overlay, perspective-tracked to each panel/hoarding in post-production. Keep all four brand placements visible together whenever their surfaces are in view. Do not accept misspelled or distorted generated text.

## Negative prompt

No vehicle redesign; no invented vehicle parts; no merging the auto, bike, and share-auto designs; no change of lane, scale, direction, or speed during transitions; no bouncing, wheel deformation, floating, clipping, or duplicated vehicles; no extra advertising copy, other brand names, logos, license text, watermarks, subtitles, or end cards; no close-up faces; no night scene, rain, fog, dramatic color grading, shaky camera, abrupt cuts, flash frames, black frames, or loop discontinuity.

## Loop and export checks

1. Export exactly 9.00 seconds, 1920x1080, 30 fps, H.264 MP4.
2. Confirm the transition centers land at 3.00 and 6.00 seconds, with the return to the auto-rickshaw completed at the 9.00-second loop point.
3. Compare the final and opening frames for matching vehicle pose and background phase; review the join repeatedly at normal speed.
4. Inspect the “OD ADS” lettering on all vehicle panels and both hoardings throughout the full clip.
