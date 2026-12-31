/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

//! Glass of the browser's own window (`backdrop-filter`), as a layer of its own.
//!
//! The engine can only blur what lies in the same layer. A web page has one of its own, so our window had to draw the page
//! and everything over it as one picture for as long as there was any glass, all of it anew for each frame. Here the page
//! stays where it is, and nothing about it is drawn again. A glass takes the layers behind it as they are, blurs them into a
//! small picture, and that picture is shown between them and whatever stands on the glass. It is kept until something
//! behind it changes, so a button on the glass costs as much as any other button.
//!
//! What the display list says comes from `scene_building.rs` (`add_backdrop_filter`), and `slice_builder.rs` puts it
//! between the layers. For each frame `prepare` looks at what lies behind, and `composite.rs` shows the picture.

use api::{BorderRadius, ClipMode, ColorF, FilterOpGraphPictureBufferId, PremultipliedColorF, PropertyBinding};
use api::units::*;
use crate::clip::{clamped_radius, intersect_rounded_rects, ClipItemKeyKind, ClipNodeId, ClipTreeBuilder};
use crate::composite::{CompositeState, CompositeTile, CompositeTileSurface};
use crate::frame_builder::{FrameBuildingContext, FrameBuildingState};
use crate::gpu_types::{BlurEdgeMode, ZBufferId};
use crate::internal_types::{FastHashMap, Filter};
use crate::render_target::RenderTargetKind;
use crate::render_task::{BlurTask, GlassTask, RenderTask, RenderTaskKind, SVGFEFilterTask};
use crate::render_task_cache::{RenderTaskCacheKey, RenderTaskCacheKeyKind};
use crate::render_task_graph::{RenderTaskGraphBuilder, RenderTaskId};
use crate::scene_builder_thread::Interners;
use crate::space::SpaceMapper;
use crate::spatial_tree::{SceneSpatialTree, SpatialNodeContainer, SpatialNodeIndex, SpatialTree};
use crate::svg_filter::{FilterGraphNode, FilterGraphOp, FilterGraphPictureReference};
use crate::tile_cache::{SliceId, TileCacheInstance, TileId};
use crate::util::{MaxRect, ScaleOffset};
use std::sync::atomic::{AtomicU64, Ordering};

/// The engine blurs no further anywhere else either (surface.rs).
const MOST_BLUR: f32 = 100.0;

/// Each picture of a glass has a number of its own, so that nobody takes an old one for it.
static NEXT_PICTURE: AtomicU64 = AtomicU64::new(1);

/// What a glass does with whatever lies behind it: a blur, then more or less colour, then darker. Any other order is left to the engine.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GlassLook {
    /// The standard deviation, in the space of the glass.
    pub blur: LayoutSize,
    pub saturate: f32,
    pub brightness: f32,
}

impl GlassLook {
    pub fn read(filters: &[Filter]) -> Option<Self> {
        let (first, rest) = filters.split_first()?;
        let blur = match *first {
            Filter::Blur { width, height, .. } if width > 0.0 && height > 0.0 => LayoutSize::new(width, height),
            _ => return None,
        };
        let (saturate, brightness) = match *rest {
            [] => (1.0, 1.0),
            [Filter::Saturate(saturate)] => (saturate, 1.0),
            [Filter::Brightness(brightness)] => (1.0, brightness),
            [Filter::Saturate(saturate), Filter::Brightness(brightness)] => (saturate, brightness),
            _ => return None,
        };
        // It is made darker while it is shown, and nothing can be shown brighter than it is.
        if (0.0 ..= 1.0).contains(&brightness) { Some(GlassLook { blur, saturate, brightness }) } else { None }
    }
}

/// What the display list says about a glass.
#[derive(Clone, Debug)]
pub struct GlassParams {
    pub rect: LayoutRect,
    pub spatial_node_index: SpatialNodeIndex,
    pub look: GlassLook,
    /// The glass can come and go slowly, together with whatever stands on it.
    pub opacities: Vec<PropertyBinding<f32>>,
}

/// Whether a layer can have all of these clips: rectangles, and round ones that make one together.
pub fn can_clip(
    mut clip_node_id: ClipNodeId,
    clip_tree_builder: &ClipTreeBuilder,
    interners: &Interners,
    spatial_tree: &SceneSpatialTree,
) -> bool {
    let mut round: Option<(LayoutRect, BorderRadius)> = None;
    while clip_node_id != ClipNodeId::NONE {
        let node = clip_tree_builder.get_node(clip_node_id);
        clip_node_id = node.parent;
        if !spatial_tree.is_root_coord_system(node.spatial_node_index) {
            return false;
        }
        let radius = match interners.clip[node.handle].key.kind {
            ClipItemKeyKind::Rectangle(ClipMode::Clip) => continue,
            ClipItemKeyKind::RoundedRectangle(radius, ClipMode::Clip) => {
                clamped_radius(&BorderRadius::from(radius), node.unsnapped_clip_rect.size())
            }
            _ => return false,
        };
        // Where it lies in the window. A box that is shifted, or that comes into sight just now, counts from its own corner, and there the round
        // corner of the window would seem to lie too.
        let to_window = spatial_tree
            .get_node_info(node.spatial_node_index)
            .snapping_transform
            .unwrap_or_else(ScaleOffset::identity);
        let rect: LayoutRect = to_window.map_rect(&node.unsnapped_clip_rect);
        let radius = BorderRadius {
            top_left: to_window.map_size(&radius.top_left),
            top_right: to_window.map_size(&radius.top_right),
            bottom_left: to_window.map_size(&radius.bottom_left),
            bottom_right: to_window.map_size(&radius.bottom_right),
            ..radius
        };
        // The same sum as in pre_update (tile_cache/mod.rs), which does it for each picture.
        round = match round {
            None if radius.can_use_fast_path_in(&rect) => Some((rect, radius)),
            None => return false,
            Some((other, other_radius)) => match intersect_rounded_rects(other, other_radius, rect, radius) {
                None => return false,
                both => both,
            },
        };
    }
    true
}

/// One thing behind a glass. While all of them are the same as before, and none was drawn anew, the glass is still right.
#[derive(Clone, Debug, PartialEq)]
struct Behind {
    /// Which tile it is, or which picture of another glass.
    number: u64,
    /// Where it lies. It moves when somebody scrolls.
    rect: DeviceRect,
    seen: DeviceRect,
    clip: Option<(DeviceRect, BorderRadius)>,
    color: Option<ColorF>,
}

/// The picture that was made last, and from what.
struct Made {
    number: u64,
    rect: DeviceIntRect,
    blur: DeviceSize,
    saturate: f32,
    behind: Vec<Behind>,
}

/// How a glass is shown in this frame.
pub struct ShownGlass {
    pub key: RenderTaskCacheKey,
    pub number: u64,
    pub rect: DeviceIntRect,
    /// Which part of the picture belongs to it. The rest only keeps the blur exact.
    pub part: (f32, f32),
    pub color: PremultipliedColorF,
    /// Something about it is different from the frame before.
    pub is_new: bool,
}

pub struct Glass {
    pub params: GlassParams,
    /// The compositor knows it by this from frame to frame.
    pub tile_id: TileId,
    /// Its place between the layers, for this frame.
    pub z_id: ZBufferId,
    pub shown: Option<ShownGlass>,
    made: Option<Made>,
}

impl Glass {
    pub fn new(params: GlassParams) -> Self {
        Glass { params, tile_id: TileId::new(), z_id: ZBufferId::invalid(), shown: None, made: None }
    }

    /// The same glass in a new display list keeps its picture, if that is still right.
    pub fn renew(old: Option<Glass>, params: Option<GlassParams>) -> Option<Glass> {
        let params = params?;
        Some(match old {
            Some(old) => Glass { params, ..old },
            None => Glass::new(params),
        })
    }

    /// Its rectangle in the space of its layer.
    pub fn local_rect(&self, layer: SpatialNodeIndex, spatial_tree: &SpatialTree) -> PictureRect {
        let map: SpaceMapper<LayoutPixel, PicturePixel> = SpaceMapper::new_with_target(
            layer,
            self.params.spatial_node_index,
            PictureRect::max_rect(),
            spatial_tree,
        );
        map.map(&self.params.rect).unwrap_or_else(PictureRect::zero)
    }
}

/// Everything that lies in the layers below, as far as somebody sees it through this rectangle, and whether any of it was drawn anew.
fn look_behind(
    slice: usize,
    rect: DeviceRect,
    composite_state: &CompositeState,
    tile_caches: &FastHashMap<SliceId, Box<TileCacheInstance>>,
) -> (Vec<Behind>, bool) {
    let mut behind = Vec::new();
    let mut is_new = false;

    for tile_cache in tile_caches.values().filter(|tile_cache| tile_cache.slice < slice) {
        if let Some(shown) = tile_cache.glass.as_ref().and_then(|glass| glass.shown.as_ref()) {
            let other = shown.rect.to_f32();
            if let Some(seen) = other.intersection(&rect) {
                let PremultipliedColorF { r, g, b, a } = shown.color;
                behind.push(Behind { number: shown.number, rect: other, seen, clip: None, color: Some(ColorF::new(r, g, b, a)) });
            }
        }

        // Films lie in the layers too, and each of their pictures is a new one.
        let films = tile_cache.sub_slices
            .iter()
            .flat_map(|sub_slice| sub_slice.compositor_surfaces.iter().map(|surface| &surface.descriptor))
            .chain(tile_cache.underlays.iter());
        for film in films {
            if let Some(seen) = film.clip_rect.intersection(&rect) {
                is_new = true;
                // It stands here too, or its last picture would stay in the glass when it has gone.
                behind.push(Behind { number: u64::MAX, rect: film.clip_rect, seen, clip: None, color: None });
            }
        }

        for tile in tile_cache.sub_slices.iter().flat_map(|sub_slice| &sub_slice.composite_tiles) {
            let CompositeTile { ref local_rect, ref local_valid_rect, ref local_dirty_rect, transform_index, .. } = *tile;
            let whole = composite_state.get_device_rect(local_rect, transform_index);
            let seen = whole
                .intersection_unchecked(&composite_state.get_device_rect(local_valid_rect, transform_index))
                .intersection_unchecked(&tile.device_clip_rect)
                .intersection_unchecked(&rect);
            if seen.is_empty() {
                continue;
            }
            is_new |= !local_dirty_rect.is_empty() &&
                composite_state.get_device_rect(local_dirty_rect, transform_index).inflate(1.0, 1.0).intersects(&seen);
            behind.push(Behind {
                number: tile.tile_id.map_or(0, |id| id.0 as u64),
                rect: whole,
                seen,
                clip: tile.clip_index.map(|index| {
                    let clip = composite_state.get_compositor_clip(index);
                    (clip.rect, clip.radius)
                }),
                color: match tile.surface {
                    CompositeTileSurface::Color { color } => Some(color),
                    _ => None,
                },
            });
        }
    }

    // The layers and their tiles come in no order.
    behind.sort_by_key(|one| one.number);
    (behind, is_new)
}

/// The steps from the layers to the picture of the glass.
fn make_picture(
    rect: DeviceIntRect,
    z_id: ZBufferId,
    blur: DeviceSize,
    saturate: f32,
    drawn: &[(DeviceRect, RenderTaskId)],
    rg_builder: &mut RenderTaskGraphBuilder,
) -> RenderTaskId {
    let size = rect.size();
    let with_rest = BlurTask::adjusted_blur_source_size(size.to_f32(), blur).to_i32();
    let behind = rg_builder.add().init(RenderTask::new_dynamic(
        with_rest,
        RenderTaskKind::Glass(GlassTask { rect, z_id }),
    ));
    // Whatever is drawn anew in this frame has to be ready first.
    for (place, task_id) in drawn {
        if place.intersects(&rect.to_f32()) {
            rg_builder.add_dependency(behind, *task_id);
        }
    }

    let blurred = RenderTask::new_blur(
        blur,
        behind,
        rg_builder,
        RenderTargetKind::Color,
        None,
        size,
        BlurEdgeMode::Mirror,
    );
    if saturate == 1.0 {
        return blurred;
    }

    let size = rg_builder.get_task(blurred).location.size();
    let all = LayoutRect::from_size(size.to_f32().cast_unit());
    let coloured = rg_builder.add().init(RenderTask::new_dynamic(
        size,
        RenderTaskKind::SVGFENode(SVGFEFilterTask {
            node: FilterGraphNode {
                kept_by_optimizer: true,
                linear: false,
                inflate: 0,
                inputs: vec![FilterGraphPictureReference {
                    buffer_id: FilterOpGraphPictureBufferId::None,
                    subregion: all,
                    offset: LayoutVector2D::zero(),
                    inflate: 0,
                    source_padding: LayoutRect::zero(),
                    target_padding: LayoutRect::zero(),
                }],
                subregion: all,
            },
            op: FilterGraphOp::SVGFEColorMatrix { values: saturation(saturate) },
            content_origin: DevicePoint::zero(),
            extra_gpu_data: None,
        }),
    ));
    rg_builder.add_dependency(coloured, blurred);
    coloured
}

/// The same numbers as for `saturate()` everywhere else (blend.glsl): what each colour adds to all of them.
fn saturation(amount: f32) -> [f32; 20] {
    let [r, g, b] = [0.2126, 0.7152, 0.0722].map(|part| part * (1.0 - amount));
    [
        r + amount, r, r, 0.0,
        g, g + amount, g, 0.0,
        b, b, b + amount, 0.0,
        0.0, 0.0, 0.0, 1.0,
        0.0, 0.0, 0.0, 0.0,
    ]
}

/// Works out how the glass of this layer is shown in this frame. Everything below it has its tiles by now.
pub fn prepare_glass(
    slice_id: SliceId,
    frame_context: &FrameBuildingContext,
    frame_state: &mut FrameBuildingState,
    tile_caches: &mut FastHashMap<SliceId, Box<TileCacheInstance>>,
) {
    let tile_cache = tile_caches.get_mut(&slice_id).expect("bug: no such layer");
    let mut glass = match tile_cache.glass.take() {
        Some(glass) => glass,
        None => return,
    };
    let slice = tile_cache.slice;
    let place = tile_cache.local_rect
        .intersection(&tile_cache.local_clip_rect)
        .map(|rect| frame_state.composite_state.get_device_rect(&rect, tile_cache.transform_index));

    glass.shown = show(&mut glass, slice, place, frame_context, frame_state, tile_caches);
    // While nobody sees it nobody looks at what changes behind it either.
    if glass.shown.is_none() {
        glass.made = None;
    }

    tile_caches.get_mut(&slice_id).expect("bug: no such layer").glass = Some(glass);
}

fn show(
    glass: &mut Glass,
    slice: usize,
    place: Option<DeviceRect>,
    frame_context: &FrameBuildingContext,
    frame_state: &mut FrameBuildingState,
    tile_caches: &FastHashMap<SliceId, Box<TileCacheInstance>>,
) -> Option<ShownGlass> {
    let GlassParams { look, ref opacities, spatial_node_index, .. } = glass.params;
    let screen = frame_context.global_screen_world_rect * frame_context.global_device_pixel_scale;
    let rect = place?.intersection(&screen)?.round();
    let opacity = opacities
        .iter()
        .fold(1.0, |all, one| all * frame_context.scene_properties.resolve_float(one))
        .min(1.0);
    if rect.is_empty() || opacity <= 0.0 {
        return None;
    }

    let scale = frame_context.spatial_tree
        .get_relative_transform(spatial_node_index, frame_context.root_spatial_node_index)
        .scale_factors();
    let blur = DeviceSize::new(look.blur.width * scale.0, look.blur.height * scale.1);
    let blur = blur * (MOST_BLUR / blur.width.max(blur.height)).min(1.0);

    let (behind, is_new) = look_behind(slice, rect, frame_state.composite_state, tile_caches);
    let rect = rect.to_i32();
    let is_right = !is_new && glass.made.as_ref().map_or(false, |made| {
        made.rect == rect && made.blur == blur && made.saturate == look.saturate && made.behind == behind
    });
    if !is_right {
        glass.made = Some(Made {
            number: NEXT_PICTURE.fetch_add(1, Ordering::Relaxed),
            rect,
            blur,
            saturate: look.saturate,
            behind,
        });
    }

    let number = glass.made.as_ref()?.number;
    let key = RenderTaskCacheKey {
        origin: DeviceIntPoint::zero(),
        size: rect.size(),
        kind: RenderTaskCacheKeyKind::Glass(number),
    };
    let z_id = glass.z_id;
    let drawn = &frame_state.drawn_tiles;
    // It is asked for in each frame, also when it stays as it is, or the cache would throw it away.
    let task_id = frame_state.resource_cache.request_glass(
        key.clone(),
        &mut frame_state.frame_gpu_data.f32,
        frame_state.rg_builder,
        &mut |rg_builder, _| make_picture(rect, z_id, blur, look.saturate, drawn, rg_builder),
    );
    // Another glass can lie over this one.
    if let Some(task_id) = task_id {
        frame_state.drawn_tiles.push((rect.to_f32(), task_id));
    }

    let with_rest = BlurTask::adjusted_blur_source_size(rect.size().to_f32(), blur);
    let light = look.brightness * opacity;
    let color = PremultipliedColorF { r: light, g: light, b: light, a: opacity };
    let is_new = glass.shown.as_ref().map_or(true, |before| before.number != number || before.color != color);
    Some(ShownGlass {
        key,
        number,
        rect,
        part: (rect.width() as f32 / with_rest.width, rect.height() as f32 / with_rest.height),
        color,
        is_new,
    })
}
