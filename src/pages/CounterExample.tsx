import React from 'react';
import Counter from '../components/Counter';

/**
 * 计数器示例页面
 * 展示 Counter 组件的不同使用方式
 */
const CounterExample: React.FC = () => {
  return (
    <div style={{ padding: '20px' }}>
      <h1>计数器组件示例</h1>
      
      {/* 默认计数器 */}
      <div style={{ marginBottom: '30px' }}>
        <h3>默认计数器（初始值0，步长1）</h3>
        <Counter />
      </div>

      {/* 自定义初始值 */}
      <div style={{ marginBottom: '30px' }}>
        <h3>自定义初始值（初始值10）</h3>
        <Counter initialValue={10} />
      </div>

      {/* 自定义步长 */}
      <div style={{ marginBottom: '30px' }}>
        <h3>自定义步长（步长5）</h3>
        <Counter step={5} />
      </div>

      {/* 带范围的计数器 */}
      <div style={{ marginBottom: '30px' }}>
        <h3>带范围的计数器（最小0，最大100）</h3>
        <Counter initialValue={50} min={0} max={100} />
      </div>

      {/* 综合配置 */}
      <div style={{ marginBottom: '30px' }}>
        <h3>综合配置（初始值20，步长2，范围0-50）</h3>
        <Counter initialValue={20} step={2} min={0} max={50} />
      </div>
    </div>
  );
};

export default CounterExample;
