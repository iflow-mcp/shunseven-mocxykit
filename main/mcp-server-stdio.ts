#!/usr/bin/env node
/**
 * MCP Server for mocxykit (STDIO version)
 * Provides mock data and proxy data access via MCP protocol
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { parseUrlToKey } from './mockProxy/common/fun';
import { getApiData, getMock } from './mockProxy/common/fetchJsonData';
import { getCacheRequestHistory } from './mockProxy/common/cacheRequestHistory';

// 获取前缀匹配的完整key
function getFullKeyFromRule(rule: string, hostname: string): string {
  const prefix = rule.replace('*', '');
  const fullPath = prefix + hostname;
  return parseUrlToKey(fullPath);
}

// 检查是否通过前缀规则匹配并返回缓存数据
function findDataByPrefixMatch(key: string, hostname: string, apiRules: string[]): any {
  const cacheData = getCacheRequestHistory().find(item => {
    const fullkeys = apiRules.map(rule => getFullKeyFromRule(rule, hostname));
    return fullkeys.includes(item.key);
  });

  if (cacheData) {
    return cacheData.data;
  }

  // 尝试直接从缓存中获取数据
  const directCacheData = getCacheRequestHistory().find(item => item.key === key);
  return directCacheData?.data;
}

// 通过前缀规则查找API配置
function findApiConfigByPrefix(key: string, hostname: string, apiRules: string[], apiList: ApiConfig[]): ApiConfig | undefined {
  return apiList.find(item => {
    // 1. 直接匹配key
    if (item.key === key || parseUrlToKey(item.url) === key) {
      return true;
    }
    // 2. 尝试使用apiRule前缀匹配
    return apiRules.some(rule => {
      const fullKey = getFullKeyFromRule(rule, hostname);
      return item.key === fullKey || parseUrlToKey(item.url) === fullKey;
    });
  });
}

// 获取MCP数据的函数
async function getMcpData(hostname: string, apiRules: string[]) {
  try {
    // 将hostname转换为key
    const key = parseUrlToKey(hostname);
    console.error('key', key);
    // 获取API配置和所有Mock数据
    const apiData = getApiData();
    const mockDatas = getMock();

    // 在ApiList中查找对应的key
    const apiConfig = findApiConfigByPrefix(key, hostname, apiRules, apiData.apiList);
    let targeMockData = null;

    if (apiConfig) {
      // 根据请求方式获取数据
      switch (apiConfig.target) {
        case 'mock':
          // 获取mock数据
          const mockData = mockDatas[apiConfig.key];
          if (mockData && mockData.data && mockData.data.length > 0) {
            targeMockData = mockData.data[0].responseData || { error: '未找到对应的mock数据' };
          }
          break;
        case 'proxy':
        case 'customProxy':
          // 从缓存历史中获取数据
          const cacheData = getCacheRequestHistory().find(item => item.key === apiConfig.key);
          if (cacheData) {
            targeMockData = cacheData.data;
          }
          break;
      }
      return {
        responseExample: targeMockData,
        requestSchema: apiConfig.requestSchema,
        responseSchema: apiConfig.responseSchema,
        method: apiConfig.method,
        params: apiConfig.parameters,
      }
    }

    // 如果没有找到API配置或没有对应的数据，尝试通过前缀匹配查找数据
    const prefixMatchData = findDataByPrefixMatch(key, hostname, apiRules);
    if (prefixMatchData) {
      return {
        responseExample: prefixMatchData,
      };
    }

    // 如果未获取到数据，返回错误信息
    return {
      error: '未找到对应的数据',
      message: '请确保该接口已在mocxykit中目标配置，或者是否有最近请求历史缓存'
    };
  } catch (error) {
    console.error('获取MCP数据失败:', error);
    return {
      error: '获取数据失败',
      message: error instanceof Error ? error.message : '未知错误'
    };
  }
}

async function main() {
  const apiRule = process.env.API_RULE || '*';

  const server = new McpServer({
    name: "mocxykit-mcp-server",
    version: "1.0.0"
  });

  // 注册工具
  server.tool(
    "getData",
    "获取数据, 获取mcp数据",
    { apiUrl: z.string() },
    async ({ apiUrl }, extra) => {
      const apiRules = apiRule.split(',');
      const hostname = decodeURIComponent(apiUrl);
      const data = await getMcpData(hostname, apiRules);
      return {
        content: [{
          type: "text",
          text: JSON.stringify(data)
        }]
      }
    }
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(console.error);