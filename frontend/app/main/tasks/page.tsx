'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/AuthContext';
import { api } from '@/lib/api';
import type { CreateTaskResponse } from '@/lib/types';
import Link from 'next/link';

export default function TaskPage() {
  const { userProfile } = useAuth();
  const [tasks, setTasks] = useState<CreateTaskResponse['task'][]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Fetch tasks
  useEffect(() => {
    const fetchTasks = async () => {
      try {
        setLoading(true);
        const response = await api.tasks.listUserTasks();
        setTasks(response.tasks || []);
      } catch (err) {
        console.error(err);
        setError('Failed to load tasks.');
      } finally {
        setLoading(false);
      }
    };

    fetchTasks();
  }, []);

  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex justify-between items-center">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Tasks</h2>
          <p className="mt-1 text-sm text-gray-600">View and manage your tasks</p>
        </div>
        {userProfile?.position === 'rbi_lead' && (
          <Link
            href="/main/tasks/new"
            className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700"
          >
            New Task
          </Link>
        )}
      </div>

      {/* Table */}
      <div className="overflow-x-auto bg-white shadow rounded-lg p-4">
        {loading && <p className="text-gray-500">Loading tasks...</p>}
        {error && <p className="text-red-500">{error}</p>}
        {!loading && tasks.length === 0 && <p className="text-gray-500">No tasks found.</p>}

        {!loading && tasks.length > 0 && (
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-2 text-left text-sm font-medium text-gray-700">Task Name</th>
                <th className="px-4 py-2 text-left text-sm font-medium text-gray-700">Start Date</th>
                <th className="px-4 py-2 text-left text-sm font-medium text-gray-700">Due Date</th>
                <th className="px-4 py-2 text-left text-sm font-medium text-gray-700">Status</th>
                <th className="px-4 py-2 text-left text-sm font-medium text-gray-700">Members</th>
                <th className="px-4 py-2 text-left text-sm font-medium text-gray-700">Created By</th>
                <th className="px-4 py-2 text-left text-sm font-medium text-gray-700">Action</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {tasks.map((task) => (
                <tr key={task.taskId}>
                  <td className="px-4 py-2 text-sm text-gray-900">{task.taskName}</td>
                  <td className="px-4 py-2 text-sm text-gray-900">{task.startDate}</td>
                  <td className="px-4 py-2 text-sm text-gray-900">{task.dueDate}</td>
                  <td className="px-4 py-2 text-sm text-gray-900">{task.status}</td>
                  <td className="px-4 py-2 text-sm text-gray-900">
                    {task.members?.join(', ')}
                  </td>
                  <td className="px-4 py-2 text-sm text-gray-900">{task.createdBy}</td>
                  <td className="px-4 py-2 text-sm text-gray-900">
                    <Link
                      href={`/main/tasks/${task.taskId}`}
                      className="px-3 py-1 bg-blue-500 text-white rounded hover:bg-blue-600 text-sm"
                    >
                      Open
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
