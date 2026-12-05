<script setup lang="ts">
import { BaseEdge, getStraightPath, type EdgeProps } from '@vue-flow/core'
import { computed } from 'vue'
import { rectEntryPoint, rectExitPoint } from './edgeGeometry'

const props = defineProps<EdgeProps>()

/**
 * Центр ноды в координатах потока: position + измеренные размеры.
 * Высота берётся из `dimensions` (по DOM), а не из стора — у нод с
 * автовысотой `height` в сторе не задан.
 */
function nodeCenter(node: EdgeProps['sourceNode']) {
  return {
    x: node.position.x + node.dimensions.width / 2,
    y: node.position.y + node.dimensions.height / 2,
  }
}

/**
 * Связь — прямой отрезок строго от центра исходной заметки к центру
 * целевой, но путь обрезается по границам обеих карточек: линия выходит
 * с края исходной заметки и входит в край целевой, где и стоит наконечник
 * стрелки (слой рёбер в Vue Flow ниже слоя нод, под карточками линия
 * всё равно не видна). Если границу найти не удалось (размеры ещё не
 * измерены, заметки перекрываются) — используем центр соответствующей
 * заметки.
 */
const path = computed(() => {
  const from = nodeCenter(props.sourceNode)
  const to = nodeCenter(props.targetNode)
  const start =
    rectExitPoint(from, to, {
      x: props.sourceNode.position.x,
      y: props.sourceNode.position.y,
      width: props.sourceNode.dimensions.width,
      height: props.sourceNode.dimensions.height,
    }) ?? from
  const end =
    rectEntryPoint(from, to, {
      x: props.targetNode.position.x,
      y: props.targetNode.position.y,
      width: props.targetNode.dimensions.width,
      height: props.targetNode.dimensions.height,
    }) ?? to

  return getStraightPath({
    sourceX: start.x,
    sourceY: start.y,
    targetX: end.x,
    targetY: end.y,
  })
})

const edgePath = computed(() => path.value[0])
</script>

<template>
  <BaseEdge :id="id" :path="edgePath" :marker-end="markerEnd" :label="undefined" :style="style" />
</template>
