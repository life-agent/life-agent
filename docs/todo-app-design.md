# 待办事项管理器设计文档

## 1. 项目概述

### 1.1 项目名称
Todo Manager - 简洁高效的待办事项管理系统

### 1.2 项目目标
创建一个功能完整、界面友好的待办事项管理应用，支持任务创建、编辑、完成标记、分类管理和优先级设置等功能。

### 1.3 目标用户
- 个人用户：需要管理日常任务和待办事项
- 团队用户：需要协作管理项目任务

---

## 2. 数据模型设计

### 2.1 实体关系图 (ERD)

```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│     User        │     │    Category     │     │      Tag        │
├─────────────────┤     ├─────────────────┤     ├─────────────────┤
│ id (PK)         │     │ id (PK)         │     │ id (PK)         │
│ username        │     │ name            │     │ name            │
│ email           │     │ color           │     │ color           │
│ password_hash   │     │ user_id (FK)    │     │ user_id (FK)    │
│ created_at      │     │ created_at      │     │ created_at      │
│ updated_at      │     │ updated_at      │     │ updated_at      │
└────────┬────────┘     └────────┬────────┘     └────────┬────────┘
         │                       │                       │
         │                       │        ┌──────────────┘
         │                       │        │
         │         ┌─────────────┴────────┴─────────┐
         │         │                                │
         │    ┌────┴────┐                    ┌──────┴──────┐
         │    │  Todo   │◄──────────────────►│  TodoTag    │
         │    ├─────────┤                    ├─────────────┤
         └──►│ id (PK) │                    │ todo_id(FK) │
              │ title   │                    │ tag_id (FK) │
              │ desc    │                    └─────────────┘
              │ status  │
              │ priority│
              │ due_date│
              │ cat_id  │──┐
              │ user_id │◄─┘
              │ created │
              │ updated │
              └─────────┘
```

### 2.2 数据表结构

#### 2.2.1 用户表 (users)
```sql
CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username        VARCHAR(50) NOT NULL UNIQUE,
    email           VARCHAR(100) NOT NULL UNIQUE,
    password_hash   VARCHAR(255) NOT NULL,
    avatar_url      VARCHAR(255),
    is_active       BOOLEAN DEFAULT true,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

#### 2.2.2 任务表 (todos)
```sql
CREATE TABLE todos (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title           VARCHAR(200) NOT NULL,
    description     TEXT,
    status          VARCHAR(20) DEFAULT 'pending', -- pending, in_progress, completed, cancelled
    priority        VARCHAR(10) DEFAULT 'medium',  -- low, medium, high, urgent
    due_date        TIMESTAMP,
    completed_at    TIMESTAMP,
    category_id     UUID REFERENCES categories(id),
    user_id         UUID NOT NULL REFERENCES users(id),
    parent_id       UUID REFERENCES todos(id),     -- 支持子任务
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

#### 2.2.3 分类表 (categories)
```sql
CREATE TABLE categories (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            VARCHAR(50) NOT NULL,
    color           VARCHAR(7) DEFAULT '#3B82F6',  -- HEX颜色代码
    icon            VARCHAR(50),                   -- 图标名称
    user_id         UUID NOT NULL REFERENCES users(id),
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(name, user_id)
);
```

#### 2.2.4 标签表 (tags)
```sql
CREATE TABLE tags (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            VARCHAR(30) NOT NULL,
    color           VARCHAR(7) DEFAULT '#6B7280',
    user_id         UUID NOT NULL REFERENCES users(id),
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(name, user_id)
);
```

#### 2.2.5 任务标签关联表 (todo_tags)
```sql
CREATE TABLE todo_tags (
    todo_id         UUID NOT NULL REFERENCES todos(id) ON DELETE CASCADE,
    tag_id          UUID NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (todo_id, tag_id)
);
```

### 2.3 TypeScript 类型定义

```typescript
// types/todo.ts

export enum TodoStatus {
  PENDING = 'pending',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled'
}

export enum Priority {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
  URGENT = 'urgent'
}

export interface User {
  id: string;
  username: string;
  email: string;
  avatarUrl?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface Category {
  id: string;
  name: string;
  color: string;
  icon?: string;
  userId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface Tag {
  id: string;
  name: string;
  color: string;
  userId: string;
  createdAt: Date;
}

export interface Todo {
  id: string;
  title: string;
  description?: string;
  status: TodoStatus;
  priority: Priority;
  dueDate?: Date;
  completedAt?: Date;
  categoryId?: string;
  category?: Category;
  userId: string;
  parentId?: string;
  subtasks?: Todo[];
  tags: Tag[];
  createdAt: Date;
  updatedAt: Date;
}

// DTOs
export interface CreateTodoDTO {
  title: string;
  description?: string;
  priority?: Priority;
  dueDate?: Date;
  categoryId?: string;
  parentId?: string;
  tagIds?: string[];
}

export interface UpdateTodoDTO {
  title?: string;
  description?: string;
  status?: TodoStatus;
  priority?: Priority;
  dueDate?: Date;
  categoryId?: string;
  tagIds?: string[];
}

export interface TodoFilterDTO {
  status?: TodoStatus;
  priority?: Priority;
  categoryId?: string;
  tagIds?: string[];
  search?: string;
  dueBefore?: Date;
  dueAfter?: Date;
  sortBy?: 'createdAt' | 'dueDate' | 'priority' | 'title';
  sortOrder?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}
```

---

## 3. API 设计

### 3.1 REST API 端点

#### 3.1.1 认证相关
```
POST   /api/auth/register          # 用户注册
POST   /api/auth/login             # 用户登录
POST   /api/auth/logout            # 用户登出
POST   /api/auth/refresh           # 刷新令牌
GET    /api/auth/me                # 获取当前用户信息
```

#### 3.1.2 任务管理
```
GET    /api/todos                  # 获取任务列表（支持筛选和分页）
POST   /api/todos                  # 创建新任务
GET    /api/todos/:id              # 获取任务详情
PUT    /api/todos/:id              # 更新任务
DELETE /api/todos/:id              # 删除任务
PATCH  /api/todos/:id/status       # 更新任务状态
POST   /api/todos/:id/subtasks     # 添加子任务
GET    /api/todos/stats            # 获取任务统计
```

#### 3.1.3 分类管理
```
GET    /api/categories             # 获取分类列表
POST   /api/categories             # 创建分类
PUT    /api/categories/:id         # 更新分类
DELETE /api/categories/:id         # 删除分类
```

#### 3.1.4 标签管理
```
GET    /api/tags                   # 获取标签列表
POST   /api/tags                   # 创建标签
PUT    /api/tags/:id               # 更新标签
DELETE /api/tags/:id               # 删除标签
```

### 3.2 API 请求/响应示例

#### 创建任务
**Request:**
```http
POST /api/todos
Content-Type: application/json
Authorization: Bearer {token}

{
  "title": "完成项目文档",
  "description": "编写API文档和用户手册",
  "priority": "high",
  "dueDate": "2024-12-31T23:59:59Z",
  "categoryId": "cat-uuid",
  "tagIds": ["tag-1", "tag-2"]
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "id": "todo-uuid",
    "title": "完成项目文档",
    "description": "编写API文档和用户手册",
    "status": "pending",
    "priority": "high",
    "dueDate": "2024-12-31T23:59:59Z",
    "category": {
      "id": "cat-uuid",
      "name": "工作",
      "color": "#3B82F6"
    },
    "tags": [
      { "id": "tag-1", "name": "重要", "color": "#EF4444" },
      { "id": "tag-2", "name": "文档", "color": "#10B981" }
    ],
    "createdAt": "2024-01-15T10:30:00Z",
    "updatedAt": "2024-01-15T10:30:00Z"
  }
}
```

#### 获取任务列表（带筛选）
**Request:**
```http
GET /api/todos?status=pending&priority=high&sortBy=dueDate&sortOrder=asc&page=1&limit=20
Authorization: Bearer {token}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": "todo-uuid-1",
        "title": "完成项目文档",
        "status": "pending",
        "priority": "high",
        "dueDate": "2024-12-31T23:59:59Z",
        "category": { "name": "工作", "color": "#3B82F6" },
        "tags": [{ "name": "重要", "color": "#EF4444" }]
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 45,
      "totalPages": 3
    }
  }
}
```

### 3.3 状态码说明

| 状态码 | 说明 |
|--------|------|
| 200 | 请求成功 |
| 201 | 创建成功 |
| 400 | 请求参数错误 |
| 401 | 未授权（需要登录）|
| 403 | 禁止访问 |
| 404 | 资源不存在 |
| 409 | 资源冲突（如重复创建）|
| 422 | 验证错误 |
| 500 | 服务器内部错误 |

---

## 4. 前端界面设计

### 4.1 界面结构

```
┌─────────────────────────────────────────────────────────────┐
│  Sidebar    │            Main Content Area                   │
│             │                                                │
│  ┌───────┐  │  ┌────────────────────────────────────────┐  │
│  │ Logo  │  │  │ Header: Title + Search + Add Button    │  │
│  └───────┘  │  └────────────────────────────────────────┘  │
│             │                                                │
│  Navigation │  ┌────────────────────────────────────────┐  │
│  ─────────  │  │ Filter Bar: Status | Priority | Date   │  │
│  ► 全部     │  └────────────────────────────────────────┘  │
│  ► 今天     │                                                │
│  ► 本周     │  ┌────────────────────────────────────────┐  │
│  ► 已逾期   │  │         Todo List View                 │  │
│  ► 已完成   │  │                                        │  │
│             │  │  ☐ 任务标题                    [标签]  │  │
│  Categories │  │     📁 分类  |  🏷️ 标签  |  📅 截止日期 │  │
│  ─────────  │  │                                        │  │
│  ● 工作     │  │  ☑ 已完成的任务 (划线显示)             │  │
│  ● 个人     │  │                                        │  │
│  ● 学习     │  │  ☐ 另一个任务                          │  │
│             │  │     📁 个人  |  🏷️ 紧急                  │  │
│  Tags       │  │                                        │  │
│  ─────────  │  └────────────────────────────────────────┘  │
│  🏷️ 重要    │                                                │
│  🏷️ 日常    │  ┌────────────────────────────────────────┐  │
│             │  │ Pagination: < 1 2 3 ... 10 >           │  │
│  Settings   │  └────────────────────────────────────────┘  │
│  👤 Profile │                                                │
│  ⚙️ Setting │                                                │
│             │                                                │
└─────────────┴────────────────────────────────────────────────┘
```

### 4.2 页面详细设计

#### 4.2.1 任务列表页
```
┌─────────────────────────────────────────────────────────────┐
│ Todo Manager                              🔍 [搜索框] [+新增]│
├─────────────────────────────────────────────────────────────┤
│ [全部 ▼] [状态 ▼] [优先级 ▼] [分类 ▼] [日期 ▼]      [筛选] │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ ☐ 完成API接口设计文档                                 │   │
│  │ 🔵 工作  |  🔴 重要  🟢 文档  |  📅 今天 17:00  [⚙️] │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ ☑ 已完成的任务（划线显示）                            │   │
│  │ 🟢 个人  |  📅 昨天  ✅ 完成于今天 09:30  [⚙️]       │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ ☐ 学习React新特性                                     │   │
│  │ 🟣 学习  |  🟡 日常  |  📅 明天  [⚙️]                │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ ☐ 买菜                                                │   │
│  │ 🟢 个人  |  📅 2024-12-25  [⚙️]                      │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
├─────────────────────────────────────────────────────────────┤
│                     < 1 2 3 4 5 ... 12 >                    │
└─────────────────────────────────────────────────────────────┘
```

#### 4.2.2 任务详情/编辑弹窗
```
┌─────────────────────────────────────────────┐
│ 任务详情                              [×]  │
├─────────────────────────────────────────────┤
│                                             │
│  标题: [完成API接口设计文档          ]      │
│                                             │
│  描述:                                      │
│  ┌─────────────────────────────────────┐   │
│  │ 编写完整的API文档，包括：              │   │
│  │ - REST端点定义                         │   │
│  │ - 请求/响应示例                        │   │
│  │ - 错误处理说明                         │   │
│  └─────────────────────────────────────┘   │
│                                             │
│  分类: [🔵 工作          ▼]                 │
│                                             │
│  优先级: ○低 ○中 ●高 ○紧急                  │
│                                             │
│  标签: [🔴 重要] [🟢 文档] [+ 添加标签]       │
│                                             │
│  截止日期: [2024-12-31] [17:00]              │
│                                             │
│  子任务:                                    │
│  ☑ 定义数据模型                              │
│  ☐ 编写API端点文档                           │
│  ☐ 添加请求示例                              │
│  [+ 添加子任务]                              │
│                                             │
│  状态: 待办                                  │
│                                             │
│  创建于: 2024-01-15 10:30                    │
│  更新于: 2024-01-15 14:20                    │
│                                             │
├─────────────────────────────────────────────┤
│  [删除]                    [取消] [保存]    │
└─────────────────────────────────────────────┘
```

#### 4.2.3 侧边栏导航
```
┌─────────────────┐
│ 📋 TodoManager  │
├─────────────────┤
│                 │
│ 📊 仪表盘        │
│                 │
│ 📋 任务视图      │
│   ├─ ► 全部     │
│   ├─ ► 今天     │
│   ├─ ► 本周     │
│   ├─ ► 已逾期   │
│   ├─ ► 已完成   │
│   └─ ► 回收站   │
│                 │
│ 📁 分类          │
│   ● 🔵 工作     │
│   ● 🟢 个人     │
│   ● 🟣 学习     │
│   ● 🟡 购物     │
│   [+ 添加分类]   │
│                 │
│ 🏷️ 标签          │
│   🏷️ 🔴 重要    │
│   🏷️ 🟡 日常    │
│   🏷️ 🟢 文档    │
│   [+ 添加标签]   │
│                 │
├─────────────────┤
│ 👤 个人资料      │
│ ⚙️ 设置         │
│ 🚪 退出登录      │
│                 │
└─────────────────┘
```

### 4.3 组件清单

| 组件名 | 说明 | Props |
|--------|------|-------|
| TodoLayout | 主布局组件 | sidebar, children |
| TodoSidebar | 侧边导航 | items, activeKey |
| TodoList | 任务列表 | todos, loading, onToggle, onEdit, onDelete |
| TodoItem | 单个任务项 | todo, onToggle, onEdit, onDelete |
| TodoFilter | 筛选栏 | filters, onChange |
| TodoModal | 任务编辑弹窗 | visible, todo, onSubmit, onCancel |
| CategoryBadge | 分类标签 | category |
| PriorityBadge | 优先级标签 | priority |
| TagList | 标签列表 | tags, onAdd, onRemove |
| SearchInput | 搜索框 | value, onChange, onSearch |
| TodoStats | 统计卡片 | stats |

### 4.4 路由设计

| 路由 | 页面 | 说明 |
|------|------|------|
| /login | 登录页 | 用户登录 |
| /register | 注册页 | 用户注册 |
| /dashboard | 仪表盘 | 任务统计概览 |
| /todos | 全部任务 | 任务列表页 |
| /todos/today | 今天 | 今日待办 |
| /todos/week | 本周 | 本周待办 |
| /todos/overdue | 已逾期 | 逾期任务 |
| /todos/completed | 已完成 | 已完成任务 |
| /categories/:id | 分类任务 | 按分类查看 |
| /tags/:id | 标签任务 | 按标签查看 |
| /settings | 设置 | 用户设置 |

### 4.5 状态管理 (Redux Store)

```typescript
// store/todoSlice.ts
interface TodoState {
  todos: Todo[];
  categories: Category[];
  tags: Tag[];
  filters: TodoFilterDTO;
  pagination: {
    page: number;
    limit: number;
    total: number;
  };
  loading: boolean;
  error: string | null;
}

// store/userSlice.ts
interface UserState {
  user: User | null;
  isAuthenticated: boolean;
  token: string | null;
}
```

---

## 5. 技术栈

### 5.1 后端
- **框架**: Node.js + Express / NestJS
- **数据库**: PostgreSQL
- **ORM**: Prisma / TypeORM
- **认证**: JWT + bcrypt
- **API文档**: Swagger/OpenAPI

### 5.2 前端
- **框架**: React 18 + TypeScript
- **状态管理**: Redux Toolkit / Zustand
- **路由**: React Router v6
- **UI库**: Ant Design / Tailwind CSS
- **HTTP客户端**: Axios
- **构建工具**: Vite

### 5.3 开发工具
- **版本控制**: Git
- **代码规范**: ESLint + Prettier
- **测试**: Jest + React Testing Library

---

## 6. 功能清单

### 6.1 核心功能 (MVP)
- [x] 用户注册/登录/登出
- [x] 任务的增删改查
- [x] 任务状态切换（待办/进行中/已完成）
- [x] 优先级设置（低/中/高/紧急）
- [x] 截止日期设置
- [x] 任务列表筛选和排序
- [x] 响应式设计

### 6.2 扩展功能
- [ ] 分类管理
- [ ] 标签系统
- [ ] 子任务支持
- [ ] 任务搜索
- [ ] 任务统计和仪表盘
- [ ] 数据导出（CSV/JSON）
- [ ] 暗黑模式
- [ ] 任务提醒通知
- [ ] 拖拽排序
- [ ] 批量操作

---

## 7. 数据库索引设计

```sql
-- 任务表索引
CREATE INDEX idx_todos_user_id ON todos(user_id);
CREATE INDEX idx_todos_status ON todos(status);
CREATE INDEX idx_todos_priority ON todos(priority);
CREATE INDEX idx_todos_due_date ON todos(due_date);
CREATE INDEX idx_todos_category_id ON todos(category_id);
CREATE INDEX idx_todos_user_status ON todos(user_id, status);
CREATE INDEX idx_todos_user_due_date ON todos(user_id, due_date);

-- 分类表索引
CREATE INDEX idx_categories_user_id ON categories(user_id);

-- 标签表索引
CREATE INDEX idx_tags_user_id ON tags(user_id);

-- 全文搜索索引
CREATE INDEX idx_todos_search ON todos USING gin(to_tsvector('english', title || ' ' || COALESCE(description, '')));
```

---

## 8. 安全考虑

1. **认证授权**
   - JWT token认证
   - 密码使用bcrypt加密
   - 敏感操作需要二次确认

2. **数据安全**
   - SQL注入防护（使用ORM参数化查询）
   - XSS防护
   - CSRF防护
   - 输入验证和清理

3. **访问控制**
   - 用户只能访问自己的数据
   - 资源级权限检查

---

## 9. 部署架构

```
┌─────────────────────────────────────────────────────────┐
│                      Client (Browser)                    │
└─────────────────────────┬───────────────────────────────┘
                          │ HTTPS
┌─────────────────────────┼───────────────────────────────┐
│                         ▼                               │
│  ┌─────────────────────────────────────────────────┐    │
│  │            Nginx (Reverse Proxy)                 │    │
│  │            - SSL termination                     │    │
│  │            - Static file serving                 │    │
│  └─────────────────────────────────────────────────┘    │
│                         │                               │
│           ┌─────────────┼─────────────┐                 │
│           ▼             ▼             ▼                 │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐        │
│  │  Frontend  │  │   API      │  │   API      │        │
│  │  (React)   │  │  Server 1  │  │  Server 2  │        │
│  │            │  │            │  │            │        │
│  │  Static    │  │  Node.js   │  │  Node.js   │        │
│  │  Files     │  │            │  │            │        │
│  └────────────┘  └─────┬──────┘  └─────┬──────┘        │
│                        │               │                │
│                        └───────┬───────┘                │
│                                │                        │
│  ┌─────────────────────────────┼─────────────────────┐  │
│  │                             ▼                     │  │
│  │  ┌─────────────────────────────────────────────┐  │  │
│  │  │         PostgreSQL (Primary)                 │  │  │
│  │  │         - Todo data                          │  │  │
│  │  │         - User data                          │  │  │
│  │  └─────────────────────────────────────────────┘  │  │
│  │  ┌─────────────────────────────────────────────┐  │  │
│  │  │         Redis (Session/Cache)                │  │  │
│  │  │         - JWT blacklist                      │  │  │
│  │  │         - Rate limiting                      │  │  │
│  │  └─────────────────────────────────────────────┘  │  │
│  └───────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────┘
```

---

## 10. 开发计划

### 阶段一: MVP (2周)
- [ ] 数据库设计和搭建
- [ ] 用户认证API
- [ ] 基础任务CRUD API
- [ ] 前端基础框架搭建
- [ ] 任务列表和编辑功能

### 阶段二: 核心功能 (2周)
- [ ] 分类和标签功能
- [ ] 任务筛选和搜索
- [ ] 仪表盘统计
- [ ] 响应式优化

### 阶段三: 增强功能 (2周)
- [ ] 子任务支持
- [ ] 拖拽排序
- [ ] 批量操作
- [ ] 数据导出

### 阶段四: 优化和部署 (1周)
- [ ] 性能优化
- [ ] 单元测试
- [ ] 部署上线

---

## 11. 附录

### 11.1 颜色方案

| 用途 | 颜色代码 | 说明 |
|------|----------|------|
| 主色 | #3B82F6 | 蓝色，用于主要操作 |
| 成功 | #10B981 | 绿色，完成状态 |
| 警告 | #F59E0B | 橙色，提醒注意 |
| 危险 | #EF4444 | 红色，删除/紧急 |
| 中性 | #6B7280 | 灰色，次要信息 |

### 11.2 优先级颜色

| 优先级 | 颜色代码 | 标签 |
|--------|----------|------|
| Low | #6B7280 | 灰色 |
| Medium | #3B82F6 | 蓝色 |
| High | #F59E0B | 橙色 |
| Urgent | #EF4444 | 红色 |

### 11.3 状态图标

| 状态 | 图标 | 颜色 |
|------|------|------|
| Pending | ☐ | 灰色 |
| In Progress | ◐ | 蓝色 |
| Completed | ☑ | 绿色 |
| Cancelled | ⊘ | 灰色 |

---

*文档版本: v1.0*
*最后更新: 2024-01-15*
*作者: Todo Team*
