<script setup lang="ts">
import { BaseEdge, getStraightPath, type EdgeProps } from '@vue-flow/core'
import { computed } from 'vue'
import { rectEntryPoint, rectExitPoint } from './edgeGeometry'

const props = defineProps<EdgeProps>()

function nodeCenter(node: EdgeProps['sourceNode']) {
  return {
    x: node.position.x + node.dimensions.width / 2,
    y: node.position.y + node.dimensions.height / 2,
  }
}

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
