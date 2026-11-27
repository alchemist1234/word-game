<template>
  <div class="page-card forbidden">
    <el-result icon="warning" title="无权限访问" sub-title="当前账号没有该页面的权限，请联系超级管理员调整角色。">
      <template #extra>
        <el-button type="primary" @click="router.replace('/dashboard')">返回看板</el-button>
      </template>
    </el-result>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'

const router = useRouter()
</script>

<style scoped>
.forbidden {
  padding: 48px 16px;
}
</style>
